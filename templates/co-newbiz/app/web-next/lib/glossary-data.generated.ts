// Generated from glossary/*.yaml for Next/Turbopack static server bundling.
// Do not edit by hand; update glossary YAML and regenerate this projection.
import type { GlossaryTerm } from "./glossary.ts";

export const GLOSSARY_TERMS: GlossaryTerm[] = [
  {
    "key": "Green Field",
    "ko": "그린필드",
    "en": "Green Field",
    "definition": {
      "ko": "기존 자산 없이 부지·설비를 새로 지어 신규 사업을 시작하는 방식.",
      "en": "A way to enter a new business by building sites and facilities from scratch without acquiring existing assets.",
      "ja": "既存資産を持たず、用地や設備を新たに建設して新規事業を始める方法です。"
    },
    "definition_ko": "기존 자산 없이 부지·설비를 새로 지어 신규 사업을 시작하는 방식.",
    "why_it_matters": {
      "ko": "브라운필드(M&A)와 검토 축이 다르다 — 인프라·인재·지역 상생·인허가 리드타임이 핵심 변수이지 딜 구조나 우발채무가 아니다.",
      "en": "The review axes differ from Brown Field (M&A): infrastructure, talent, local community relations, and permit lead times are the key variables, not deal structure or contingent liabilities.",
      "ja": "ブラウンフィールド（M&A）とは検討の軸が異なります。インフラ、人材、地域との共生、許認可のリードタイムが重要な変数であり、ディール構造や偶発債務ではありません。"
    },
    "why_it_matters_ko": "브라운필드(M&A)와 검토 축이 다르다 — 인프라·인재·지역 상생·인허가 리드타임이 핵심 변수이지 딜 구조나 우발채무가 아니다.",
    "category": "business",
    "aliases": [
      "신규 설립",
      "GF"
    ],
    "related": [
      "Brown Field",
      "Stage Gate"
    ],
    "used_in": [
      "greenfield-feasibility",
      "site-infrastructure-assessment"
    ],
    "owner": "greenfield-agent",
    "aliases_localized": {
      "en": [
        "New establishment",
        "GF"
      ],
      "ja": [
        "新規設立",
        "GF"
      ]
    }
  },
  {
    "key": "Brown Field",
    "ko": "브라운필드",
    "en": "Brown Field",
    "definition": {
      "ko": "기존 기업이나 사업부를 인수해 신규 사업에 진출하는 방식(M&A).",
      "en": "A way to enter a new business by acquiring an existing company or business unit (M&A).",
      "ja": "既存の企業や事業部を買収して新規事業に進出する方法（M&A）です。"
    },
    "definition_ko": "기존 기업이나 사업부를 인수해 신규 사업에 진출하는 방식(M&A).",
    "why_it_matters": {
      "ko": "딜 구조·우발채무·인증 승계·고객 이탈 같은 그린필드에 없는 리스크 축이 붙는다. 필수 교차검증 6종이 이 방식에만 적용된다.",
      "en": "Risk axes that do not exist in Green Field are added, such as deal structure, contingent liabilities, certification transferability, and customer attrition. The six mandatory cross-validators apply only to this route.",
      "ja": "ディール構造、偶発債務、認証の承継、顧客離れなど、グリーンフィールドにはないリスク軸が加わります。必須の相互検証6種類はこの方式にのみ適用されます。"
    },
    "why_it_matters_ko": "딜 구조·우발채무·인증 승계·고객 이탈 같은 그린필드에 없는 리스크 축이 붙는다. 필수 교차검증 6종이 이 방식에만 적용된다.",
    "category": "business",
    "aliases": [
      "M&A",
      "BF"
    ],
    "related": [
      "Green Field",
      "Change of Control"
    ],
    "used_in": [
      "brownfield-feasibility"
    ],
    "owner": "brownfield-agent",
    "aliases_localized": {
      "en": [
        "M&A",
        "BF"
      ],
      "ja": [
        "M&A",
        "BF"
      ]
    }
  },
  {
    "key": "Checklist Review Status",
    "ko": "체크리스트 항목 검토 상태",
    "en": "Checklist Review Status",
    "definition": {
      "ko": "체크리스트 항목마다 붙는 세 단계 표시. 'AI 작성·검토 전'(draft-AI, 표시가 없으면 기본값), '법무 검토됨'(counsel-reviewed, 검토자 이름·일자 필수), '확정'(confirmed, 검토자 이름·일자 필수).",
      "en": "A three-level status attached to each checklist item: Draft AI Status (draft-AI, the default when unmarked), Counsel Reviewed Status (counsel-reviewed, reviewer name and date required), and Confirmed Status (confirmed, reviewer name and date required).",
      "ja": "チェックリスト項目ごとに付く3段階の表示です。「AI作成・未レビュー」（draft-AI、表示がなければ既定値）、「法務レビュー済み」（counsel-reviewed、レビュー者名と日付必須）、「確定」（confirmed、レビュー者名と日付必須）。"
    },
    "definition_ko": "체크리스트 항목마다 붙는 세 단계 표시. 'AI 작성·검토 전'(draft-AI, 표시가 없으면 기본값), '법무 검토됨'(counsel-reviewed, 검토자 이름·일자 필수), '확정'(confirmed, 검토자 이름·일자 필수).",
    "why_it_matters": {
      "ko": "AI가 쓰고 AI가 검토한 항목은 1차 검토일 뿐 확정이 아니다. 화면에 상태를 드러내 사람이 어느 항목을 더 확인해야 하는지 알게 한다. 참고용 표시이며 게이트 통과를 막지 않는다.",
      "en": "An item written and reviewed by AI is only a first review, not confirmation. Showing the status on screen tells people which items still need human confirmation. It is an advisory marker and does not block gate passage.",
      "ja": "AIが作成しAIがレビューした項目は一次レビューにすぎず、確定ではありません。画面に状態を示して、人がどの項目をさらに確認すべきか分かるようにします。参考表示であり、ゲート通過を妨げません。"
    },
    "why_it_matters_ko": "AI가 쓰고 AI가 검토한 항목은 1차 검토일 뿐 확정이 아니다. 화면에 상태를 드러내 사람이 어느 항목을 더 확인해야 하는지 알게 한다. 참고용 표시이며 게이트 통과를 막지 않는다.",
    "category": "business",
    "aliases": [
      "항목 검토 상태"
    ],
    "related": [
      "Draft AI Status",
      "Counsel Reviewed Status",
      "Confirmed Status",
      "Stage Gate"
    ],
    "used_in": [
      "legal-due-diligence"
    ],
    "owner": "glossary-curator",
    "aliases_localized": {
      "en": [
        "Item review status"
      ],
      "ja": [
        "項目の検討状況"
      ]
    }
  },
  {
    "key": "Draft AI Status",
    "ko": "AI 작성·검토 전",
    "en": "Draft AI Status",
    "definition": {
      "ko": "체크리스트 항목의 기본 상태. AI가 쓰거나 AI만 검토했고 사람이 아직 확인하지 않았다는 표시(draft-AI). 표시가 없으면 이 상태로 본다.",
      "en": "The default status of a checklist item. It indicates the item was written by AI or reviewed only by AI and has not yet been checked by a person (draft-AI). An unmarked item is treated as this status.",
      "ja": "チェックリスト項目の既定の状態です。AIが作成したか、AIだけがレビューし、まだ人が確認していないことを示します（draft-AI）。表示がない場合はこの状態とみなします。"
    },
    "definition_ko": "체크리스트 항목의 기본 상태. AI가 쓰거나 AI만 검토했고 사람이 아직 확인하지 않았다는 표시(draft-AI). 표시가 없으면 이 상태로 본다.",
    "why_it_matters": {
      "ko": "이 상태의 항목은 사람이 더 확인해야 할 대상이다. AI 검토는 1차 검토일 뿐이며 확정으로 읽으면 안 된다.",
      "en": "Items in this status are what people still need to confirm. AI review is only a first review and must not be read as confirmation.",
      "ja": "この状態の項目は、人がさらに確認すべき対象です。AIのレビューは一次レビューにすぎず、確定として読んではいけません。"
    },
    "why_it_matters_ko": "이 상태의 항목은 사람이 더 확인해야 할 대상이다. AI 검토는 1차 검토일 뿐이며 확정으로 읽으면 안 된다.",
    "category": "business",
    "aliases": [
      "draft-AI",
      "AI 작성",
      "검토 전"
    ],
    "related": [
      "Checklist Review Status",
      "Counsel Reviewed Status",
      "Confirmed Status"
    ],
    "used_in": [
      "legal-due-diligence"
    ],
    "owner": "glossary-curator",
    "aliases_localized": {
      "en": [
        "draft-AI",
        "AI-authored",
        "Before review"
      ],
      "ja": [
        "draft-AI",
        "AI作成",
        "検討前"
      ]
    }
  },
  {
    "key": "Counsel Reviewed Status",
    "ko": "법무 검토됨",
    "en": "Counsel Reviewed Status",
    "definition": {
      "ko": "법무 담당자가 항목을 검토했다는 표시(counsel-reviewed). 검토자 이름과 검토 일자를 반드시 함께 남긴다.",
      "en": "A status indicating that legal counsel has reviewed the item (counsel-reviewed). The reviewer's name and the review date must always be recorded together.",
      "ja": "法務担当者が項目をレビューしたことを示す表示です（counsel-reviewed）。レビュー者名とレビュー日を必ず併記します。"
    },
    "definition_ko": "법무 담당자가 항목을 검토했다는 표시(counsel-reviewed). 검토자 이름과 검토 일자를 반드시 함께 남긴다.",
    "why_it_matters": {
      "ko": "법령·계약 관련 항목은 법무 검토를 거쳐야 AI 초안 단계를 벗어난다. 검토자와 일자가 없으면 책임 소재를 추적할 수 없다.",
      "en": "Statute- and contract-related items must go through legal review before they leave the AI draft stage. Without the reviewer and date, accountability cannot be traced.",
      "ja": "法令や契約に関わる項目は、法務レビューを経なければAIの草案段階を抜けません。レビュー者と日付がなければ、責任の所在を追跡できません。"
    },
    "why_it_matters_ko": "법령·계약 관련 항목은 법무 검토를 거쳐야 AI 초안 단계를 벗어난다. 검토자와 일자가 없으면 책임 소재를 추적할 수 없다.",
    "category": "business",
    "aliases": [
      "counsel-reviewed",
      "법무 검토"
    ],
    "related": [
      "Checklist Review Status",
      "Draft AI Status",
      "Confirmed Status"
    ],
    "used_in": [
      "legal-due-diligence"
    ],
    "owner": "glossary-curator",
    "aliases_localized": {
      "en": [
        "counsel-reviewed",
        "Legal review"
      ],
      "ja": [
        "counsel-reviewed",
        "法務検討"
      ]
    }
  },
  {
    "key": "Confirmed Status",
    "ko": "확정",
    "en": "Confirmed Status",
    "definition": {
      "ko": "담당자가 항목 내용을 최종 확인했다는 표시(confirmed). 검토자 이름과 확인 일자를 반드시 함께 남긴다.",
      "en": "A status indicating that the responsible person has finally confirmed the item's content (confirmed). The reviewer's name and confirmation date must always be recorded together.",
      "ja": "担当者が項目内容を最終的に確認したことを示す表示です（confirmed）。確認者名と確認日を必ず併記します。"
    },
    "definition_ko": "담당자가 항목 내용을 최종 확인했다는 표시(confirmed). 검토자 이름과 확인 일자를 반드시 함께 남긴다.",
    "why_it_matters": {
      "ko": "세 단계 가운데 가장 높은 확인 수준이다. 그래도 참고용 표시이며, 게이트 통과와 투자 결정은 사람이 내린다.",
      "en": "It is the highest confirmation level among the three statuses. Even so, it is an advisory marker: gate passage and investment decisions are made by people.",
      "ja": "3段階のうち最も高い確認水準です。それでも参考表示であり、ゲート通過と投資判断は人が行います。"
    },
    "why_it_matters_ko": "세 단계 가운데 가장 높은 확인 수준이다. 그래도 참고용 표시이며, 게이트 통과와 투자 결정은 사람이 내린다.",
    "category": "business",
    "aliases": [
      "confirmed",
      "확정됨"
    ],
    "related": [
      "Checklist Review Status",
      "Draft AI Status",
      "Counsel Reviewed Status"
    ],
    "used_in": [
      "legal-due-diligence"
    ],
    "owner": "glossary-curator",
    "aliases_localized": {
      "en": [
        "confirmed",
        "Confirmed"
      ],
      "ja": [
        "confirmed",
        "確定済み"
      ]
    }
  },
  {
    "key": "Investment Vehicle",
    "ko": "투자 주체",
    "en": "Investment Vehicle",
    "definition": {
      "ko": "투자가 실행되는 주체이자 통로(직접 투자, SPC, 지주회사, 사내 분사, 합작법인 등). S10에서 4축(세무 구조·책임 분리·재무 레버리지·엑시트 구조) 검토와 함께 정한다(ADR-0045).",
      "en": "The entity and channel through which an investment is executed (direct investment, SPV, holding company, internal spin-off, joint venture, etc.). It is decided at S10 together with a four-axis review (tax structure, liability separation, financial leverage, exit structure) (ADR-0045).",
      "ja": "投資が実行される主体かつ経路です（直接投資、SPV、持株会社、社内分社、合弁会社など）。S10で4軸（税務構造、責任分離、財務レバレッジ、エグジット構造）の検討とともに決めます（ADR-0045）。"
    },
    "definition_ko": "투자가 실행되는 주체이자 통로(직접 투자, SPC, 지주회사, 사내 분사, 합작법인 등). S10에서 4축(세무 구조·책임 분리·재무 레버리지·엑시트 구조) 검토와 함께 정한다(ADR-0045).",
    "why_it_matters": {
      "ko": "투자 주체의 선택이 세금 비용, 책임 분리, 차입 여력, 엑시트 선택지를 함께 결정하며, 계약 체결 뒤에는 적은 비용으로 바꾸기 어렵다. 과거 음차어 '비히클' 대신 '투자 주체'를 쓴다.",
      "en": "The choice of investment vehicle determines tax costs, liability separation, borrowing capacity, and exit options at the same time, and is hard to change cheaply once contracts are signed. This term is used instead of the older transliteration.",
      "ja": "投資主体の選択は税務コスト、責任分離、借入余力、エグジットの選択肢を同時に決めます。契約締結後は低コストで変えにくいためです。旧来の音訳語ではなく「投資主体」を使います。"
    },
    "why_it_matters_ko": "투자 주체의 선택이 세금 비용, 책임 분리, 차입 여력, 엑시트 선택지를 함께 결정하며, 계약 체결 뒤에는 적은 비용으로 바꾸기 어렵다. 과거 음차어 '비히클' 대신 '투자 주체'를 쓴다.",
    "category": "business",
    "related": [
      "Brown Field",
      "Establishment Entity Form",
      "Stage Gate"
    ],
    "used_in": [
      "investment-vehicle-structuring",
      "brownfield-feasibility",
      "jv-structuring"
    ],
    "owner": "brownfield-agent"
  },
  {
    "key": "Establishment Entity Form",
    "ko": "설립 법인 형태",
    "en": "Establishment Entity Form",
    "definition": {
      "ko": "그린필드 신규 설립 시 사업을 담을 법인의 형태(단독 법인, 합작법인, 지점·사업장 등). S10에서 그린필드 경로의 투자 주체 자리에 쓰는 표현이다.",
      "en": "The legal form of the entity that will hold the business when establishing a new Green Field company (wholly owned company, joint venture, branch or place of business, etc.). At S10 this term is used in place of Investment Vehicle for the Green Field route.",
      "ja": "グリーンフィールドを新設する際に事業を担う法人の形態です（単独法人、合弁会社、支店・事業所など）。S10ではグリーンフィールド経路の「投資主体」の位置にこの表現を使います。"
    },
    "definition_ko": "그린필드 신규 설립 시 사업을 담을 법인의 형태(단독 법인, 합작법인, 지점·사업장 등). S10에서 그린필드 경로의 투자 주체 자리에 쓰는 표현이다.",
    "why_it_matters": {
      "ko": "법인 형태에 따라 인허가 주체, 세무 처리, 책임 범위, 자금 조달 방식이 달라지며 설립 뒤 변경은 비용이 크다. 그린필드에서는 '투자 주체' 대신 이 표현을 쓴다.",
      "en": "The entity form changes the permit holder, tax treatment, scope of liability, and financing method, and changing it after establishment is costly. For Green Field, use this term instead of Investment Vehicle.",
      "ja": "法人形態によって許認可の主体、税務処理、責任の範囲、資金調達方法が変わり、設立後の変更は高コストです。グリーンフィールドでは「投資主体」ではなくこの表現を使います。"
    },
    "why_it_matters_ko": "법인 형태에 따라 인허가 주체, 세무 처리, 책임 범위, 자금 조달 방식이 달라지며 설립 뒤 변경은 비용이 크다. 그린필드에서는 '투자 주체' 대신 이 표현을 쓴다.",
    "category": "business",
    "related": [
      "Investment Vehicle",
      "Green Field"
    ],
    "used_in": [
      "greenfield-feasibility",
      "investment-vehicle-structuring"
    ],
    "owner": "greenfield-agent"
  },
  {
    "key": "Establishment Mode",
    "ko": "설립 방식",
    "en": "Establishment Mode",
    "definition": {
      "ko": "그린필드 사업을 어떤 법적 틀로 추진할지 정하는 프로젝트 단위 선택. '신규 법인 설립'과 '신규 사업부 추진' 두 가지가 있다. 사람이 S10에서 확정하며, 에이전트는 제안만 할 수 있다.",
      "en": "The project-level choice of which legal framework to use for a Green Field business. There are two options: New Legal Entity Formation and New Business Unit. A person confirms it at S10; agents can only propose.",
      "ja": "グリーンフィールド事業をどの法的枠組みで進めるかを決めるプロジェクト単位の選択です。「新規法人設立」と「新規事業部推進」の2つがあります。S10で人が確定し、エージェントは提案のみできます。"
    },
    "definition_ko": "그린필드 사업을 어떤 법적 틀로 추진할지 정하는 프로젝트 단위 선택. '신규 법인 설립'과 '신규 사업부 추진' 두 가지가 있다. 사람이 S10에서 확정하며, 에이전트는 제안만 할 수 있다.",
    "why_it_matters": {
      "ko": "설립 방식에 따라 S11 실행 5단계와 점검 목록이 달라지고, 책임 격리 여부가 갈린다. 선택한 이유를 남겨 투자심의위원회가 근거를 볼 수 있게 한다. 투자 주체를 정하는 '추진 주체(origin)'와는 다른 축이다.",
      "en": "The establishment mode changes the five S11 execution steps and the checklist, and determines whether liability is isolated. Record the reason for the choice so the investment committee can see the basis. It is a different axis from the origin choice that determines the investment vehicle.",
      "ja": "設立方式によってS11の実行5ステップと点検項目が変わり、責任分離の有無も分かれます。選択理由を残し、投資委員会が根拠を確認できるようにします。投資主体を決める「推進主体（origin）」とは別の軸です。"
    },
    "why_it_matters_ko": "설립 방식에 따라 S11 실행 5단계와 점검 목록이 달라지고, 책임 격리 여부가 갈린다. 선택한 이유를 남겨 투자심의위원회가 근거를 볼 수 있게 한다. 투자 주체를 정하는 '추진 주체(origin)'와는 다른 축이다.",
    "category": "business",
    "aliases": [
      "new_entity/business_unit",
      "establishment_mode"
    ],
    "related": [
      "Green Field",
      "Establishment Entity Form",
      "New Legal Entity Formation",
      "New Business Unit"
    ],
    "used_in": [
      "greenfield-feasibility"
    ],
    "owner": "greenfield-agent",
    "aliases_localized": {
      "en": [
        "new_entity/business_unit",
        "establishment_mode"
      ],
      "ja": [
        "new_entity/business_unit",
        "establishment_mode"
      ]
    }
  },
  {
    "key": "New Legal Entity Formation",
    "ko": "신규 법인 설립",
    "en": "New Legal Entity Formation",
    "definition": {
      "ko": "그린필드 사업을 담을 새 법인을 세워 추진하는 설립 방식(내부 코드 new_entity). S11에서 설립 준비·법인등기·인허가 분류·인력 이전·완료 확인의 5단계를 실행한다.",
      "en": "An establishment mode that creates a new legal entity to hold the Green Field business (internal code new_entity). At S11 it runs five steps: establishment preparation, corporate registration, permit classification, personnel transfer, and completion confirmation.",
      "ja": "グリーンフィールド事業を担う新法人を設立して進める設立方式です（内部コード new_entity）。S11で設立準備、法人登記、許認可分類、人員移転、完了確認の5ステップを実行します。"
    },
    "definition_ko": "그린필드 사업을 담을 새 법인을 세워 추진하는 설립 방식(내부 코드 new_entity). S11에서 설립 준비·법인등기·인허가 분류·인력 이전·완료 확인의 5단계를 실행한다.",
    "why_it_matters": {
      "ko": "새 법인은 책임을 모회사와 나눌 수 있지만 설립·운영 부담이 따른다. 합작 추진이면 반드시 이 방식이다.",
      "en": "A new entity can separate liability from the parent company but brings establishment and operating burdens. Any joint-venture structure must use this mode.",
      "ja": "新法人は親会社と責任を分けられますが、設立・運営の負担が伴います。合弁で進める場合は必ずこの方式です。"
    },
    "why_it_matters_ko": "새 법인은 책임을 모회사와 나눌 수 있지만 설립·운영 부담이 따른다. 합작 추진이면 반드시 이 방식이다.",
    "category": "business",
    "aliases": [
      "new_entity"
    ],
    "related": [
      "Establishment Mode",
      "Establishment Entity Form",
      "New Business Unit"
    ],
    "used_in": [
      "greenfield-feasibility"
    ],
    "owner": "greenfield-agent",
    "aliases_localized": {
      "en": [
        "new_entity"
      ],
      "ja": [
        "new_entity"
      ]
    }
  },
  {
    "key": "New Business Unit",
    "ko": "신규 사업부 추진",
    "en": "New Business Unit",
    "definition": {
      "ko": "새 법인을 세우지 않고 기존 법인 안의 사업부로 신사업을 추진하는 설립 방식(내부 코드 business_unit). 우리 회사가 단독으로 추진할 때만 고를 수 있다. S11에서 사업부 신설 결의·사업자등록 정리·인허가 명의 확인·인력 배치·완료 확인의 5단계를 실행한다.",
      "en": "An establishment mode that pursues a new business as a business unit inside an existing legal entity without creating a new company (internal code business_unit). It can be chosen only when our company pursues the business alone. At S11 it runs five steps: business unit creation resolution, business registration cleanup, permit holder confirmation, personnel assignment, and completion confirmation.",
      "ja": "新法人を設立せず、既存法人内の事業部として新規事業を進める設立方式です（内部コード business_unit）。当社が単独で進める場合にのみ選べます。S11で事業部新設決議、事業者登録の整理、許認可名義の確認、人員配置、完了確認の5ステップを実行します。"
    },
    "definition_ko": "새 법인을 세우지 않고 기존 법인 안의 사업부로 신사업을 추진하는 설립 방식(내부 코드 business_unit). 우리 회사가 단독으로 추진할 때만 고를 수 있다. S11에서 사업부 신설 결의·사업자등록 정리·인허가 명의 확인·인력 배치·완료 확인의 5단계를 실행한다.",
    "why_it_matters": {
      "ko": "법인 설립 절차는 줄지만 책임이 격리되지 않아 사업부의 부채와 책임이 모두 기존 법인에 남는다. 투자심의 자료에 이 점이 항상 표시된다.",
      "en": "The incorporation process is shorter, but liability is not isolated, so the unit's debts and liabilities remain with the existing company. The IC package always flags this point.",
      "ja": "法人設立手続きは減りますが、責任が分離されず、事業部の負債と責任がすべて既存法人に残ります。投資委員会資料には常にこの点が表示されます。"
    },
    "why_it_matters_ko": "법인 설립 절차는 줄지만 책임이 격리되지 않아 사업부의 부채와 책임이 모두 기존 법인에 남는다. 투자심의 자료에 이 점이 항상 표시된다.",
    "category": "business",
    "aliases": [
      "business_unit",
      "신규 사업부"
    ],
    "related": [
      "Establishment Mode",
      "New Legal Entity Formation",
      "Business Unit Form"
    ],
    "used_in": [
      "greenfield-feasibility"
    ],
    "owner": "greenfield-agent",
    "aliases_localized": {
      "en": [
        "business_unit",
        "New business unit"
      ],
      "ja": [
        "business_unit",
        "新規事業部"
      ]
    }
  },
  {
    "key": "Business Unit Form",
    "ko": "사업부 신설 형태",
    "en": "Business Unit Form",
    "definition": {
      "ko": "신규 사업부 추진을 택했을 때 사업부를 만드는 모양(독립 사업부, 기존 사업부 내 팀, 사내 독립 기업(CIC)). 법인 형태 대신 S10에서 정한다.",
      "en": "The shape of the business unit when New Business Unit is chosen (independent division, team inside an existing division, or company-in-company (CIC)). It is decided at S10 instead of an entity form.",
      "ja": "新規事業部推進を選んだときに事業部を作る形です（独立事業部、既存事業部内のチーム、社内独立企業（CIC））。法人形態の代わりにS10で決めます。"
    },
    "definition_ko": "신규 사업부 추진을 택했을 때 사업부를 만드는 모양(독립 사업부, 기존 사업부 내 팀, 사내 독립 기업(CIC)). 법인 형태 대신 S10에서 정한다.",
    "why_it_matters": {
      "ko": "형태에 따라 손익을 따로 관리할지, 위임전결을 어디까지 줄지가 달라진다. 어느 쪽이든 별도 법인이 아니어서 책임 격리는 없다.",
      "en": "The form changes whether profit and loss is managed separately and how far delegation authority extends. In either case, it is not a separate legal entity, so liability is not isolated.",
      "ja": "形態によって損益を別管理するか、委任決裁をどこまで下ろすかが変わります。いずれも別法人ではないため、責任の分離はありません。"
    },
    "why_it_matters_ko": "형태에 따라 손익을 따로 관리할지, 위임전결을 어디까지 줄지가 달라진다. 어느 쪽이든 별도 법인이 아니어서 책임 격리는 없다.",
    "category": "business",
    "related": [
      "New Business Unit",
      "Establishment Mode",
      "Establishment Entity Form"
    ],
    "used_in": [
      "greenfield-feasibility"
    ],
    "owner": "greenfield-agent"
  },
  {
    "key": "Stage Gate",
    "ko": "단계별 심사 체계(스테이지 게이트)",
    "en": "Stage Gate",
    "definition": {
      "ko": "Screening → Pre-FS → FS → DD → 법인 투자심의위원회 → 그룹 투자심의위원회 순으로 진행되는 신사업 검토 단계.",
      "en": "The new-business review stages proceeding in order: Screening → Pre-FS → FS → DD → Entity IC → Group IC.",
      "ja": "Screening → Pre-FS → FS → DD → 法人投資委員会 → グループ投資委員会の順に進む新規事業検討のステージです。"
    },
    "definition_ko": "Screening → Pre-FS → FS → DD → 법인 투자심의위원회 → 그룹 투자심의위원회 순으로 진행되는 신사업 검토 단계.",
    "why_it_matters": {
      "ko": "각 게이트마다 필수 산출물과 통과 조건이 다르다. 게이트를 건너뛰면 시스템이 다음 단계 진입을 차단한다.",
      "en": "Each gate has different required artifacts and pass conditions. Skipping a gate is blocked by the system from entering the next stage.",
      "ja": "ゲートごとに必須成果物と通過条件が異なります。ゲートを飛ばすと、システムが次のステージへの進入を遮断します。"
    },
    "why_it_matters_ko": "각 게이트마다 필수 산출물과 통과 조건이 다르다. 게이트를 건너뛰면 시스템이 다음 단계 진입을 차단한다.",
    "category": "business",
    "aliases": [
      "게이트",
      "스테이지 게이트",
      "게이트 심사"
    ],
    "related": [
      "Entity IC",
      "Group IC",
      "Kill Criteria"
    ],
    "used_in": [
      "stage-gate-governance"
    ],
    "owner": "process-governance-manager",
    "aliases_localized": {
      "en": [
        "Gate",
        "Stage gate",
        "Gate review"
      ],
      "ja": [
        "ゲート",
        "ステージゲート",
        "ゲート審査"
      ]
    }
  },
  {
    "key": "Pre-FS",
    "ko": "예비타당성 검토",
    "en": "Preliminary Feasibility Study",
    "definition": {
      "ko": "본 타당성 검토(FS) 이전에 수행하는 약식 검토 단계.",
      "en": "A simplified review stage conducted before the full feasibility study (FS).",
      "ja": "本格的な実現可能性検討（FS）の前に実施する簡易検討ステージです。"
    },
    "definition_ko": "본 타당성 검토(FS) 이전에 수행하는 약식 검토 단계.",
    "why_it_matters": {
      "ko": "이 단계에서 이미 데이터 신뢰도·프록시 체인 등급이 산출되므로, Pre-FS의 종합 등급이 낮으면 FS로 넘어가기 전에 데이터를 보강해야 한다.",
      "en": "Data confidence and proxy chain grades are already computed at this stage, so if the Pre-FS overall grade is low, data must be strengthened before proceeding to FS.",
      "ja": "この段階で既にデータ信頼度やプロキシチェーンの等級が算出されるため、Pre-FSの総合等級が低ければ、FSに進む前にデータを補強する必要があります。"
    },
    "why_it_matters_ko": "이 단계에서 이미 데이터 신뢰도·프록시 체인 등급이 산출되므로, Pre-FS의 종합 등급이 낮으면 FS로 넘어가기 전에 데이터를 보강해야 한다.",
    "category": "business",
    "related": [
      "Stage Gate"
    ],
    "used_in": [
      "stage-gate-governance",
      "investment-feasibility-modeling"
    ],
    "owner": "process-governance-manager"
  },
  {
    "key": "Entity IC",
    "ko": "법인 투자심의위원회",
    "en": "Entity Investment Committee",
    "aliases": [
      "Entity IC",
      "Entity-IC",
      "법인 심의",
      "IC 심의"
    ],
    "definition": {
      "ko": "개별 계열사 단위에서 진행되는 투자 승인 심의.",
      "en": "The investment approval review conducted at the individual affiliate level.",
      "ja": "個別の関連会社単位で行われる投資承認の審議です。"
    },
    "definition_ko": "개별 계열사 단위에서 진행되는 투자 승인 심의.",
    "why_it_matters": {
      "ko": "그룹 투자심의위원회 진입의 시스템 강제 선행 조건이다. 법인 투자심의위원회 승인 없이 그룹 절차에 들어갈 수 없다.",
      "en": "It is a system-enforced prerequisite for entering the Group IC. Group-level proceedings cannot begin without Entity IC approval.",
      "ja": "グループ投資委員会へ進むための、システムで強制される前提条件です。法人投資委員会の承認なしにグループ手続きへ入ることはできません。"
    },
    "why_it_matters_ko": "그룹 투자심의위원회 진입의 시스템 강제 선행 조건이다. 법인 투자심의위원회 승인 없이 그룹 절차에 들어갈 수 없다.",
    "category": "business",
    "related": [
      "Group IC",
      "Stage Gate"
    ],
    "used_in": [
      "two-tier-approval-chain"
    ],
    "owner": "process-governance-manager",
    "aliases_localized": {
      "en": [
        "Entity IC",
        "Entity-IC",
        "Entity review",
        "IC review"
      ],
      "ja": [
        "Entity IC",
        "Entity-IC",
        "法人審議",
        "IC審議"
      ]
    }
  },
  {
    "key": "Group IC",
    "ko": "그룹 투자심의위원회",
    "en": "Group Investment Committee",
    "aliases": [
      "Group IC",
      "Group-IC",
      "그룹 IC",
      "그룹 심의"
    ],
    "definition": {
      "ko": "계열사 개별 승인과 별개로 그룹 차원에서 진행되는 심의로, 포트폴리오 정합성·자본 배분 우선순위를 본다.",
      "en": "A group-level review separate from individual affiliate approval that examines portfolio fit and capital allocation priorities.",
      "ja": "各社の個別承認とは別に、グループ単位で行う審議で、ポートフォリオとの整合性や資本配分の優先順位を確認します。"
    },
    "definition_ko": "계열사 개별 승인과 별개로 그룹 차원에서 진행되는 심의로, 포트폴리오 정합성·자본 배분 우선순위를 본다.",
    "why_it_matters": {
      "ko": "각사 기준 전부 Green인 안건이 여러 개 올라와도 자본은 하나다. 그룹 투자심의위원회는 승인/부결이 아니라 순위 결정인 경우가 많다.",
      "en": "Even when multiple proposals are all Green on individual criteria, there is only one pool of capital. Group IC often ranks proposals rather than simply approving or rejecting them.",
      "ja": "各社基準ですべてGreenの案件が複数上がっても、資本は一つです。グループ投資委員会は承認・否決ではなく、順位付けを行うことが多くあります。"
    },
    "why_it_matters_ko": "각사 기준 전부 Green인 안건이 여러 개 올라와도 자본은 하나다. 그룹 투자심의위원회는 승인/부결이 아니라 순위 결정인 경우가 많다.",
    "category": "business",
    "related": [
      "Entity IC",
      "Group Agenda"
    ],
    "used_in": [
      "group-level-review",
      "portfolio-fit-assessment"
    ],
    "owner": "group-review-agent",
    "aliases_localized": {
      "en": [
        "Group IC",
        "Group-IC",
        "Group IC",
        "Group review"
      ],
      "ja": [
        "Group IC",
        "Group-IC",
        "グループIC",
        "グループ審議"
      ]
    }
  },
  {
    "key": "Kill Criteria",
    "ko": "중단 기준",
    "en": "Kill Criteria",
    "definition": {
      "ko": "사전에 정의된 조건 충족 시 검토를 자동으로 중단시키는 규칙(예 — 필수 인증 미취득, 대출 약정 조건(커버넌트) 위반).",
      "en": "Rules that automatically halt a review when predefined conditions are met (for example, failure to obtain a required certification or a covenant breach).",
      "ja": "あらかじめ定義した条件を満たすと検討を自動的に中止させるルールです（例：必須認証の未取得、ローン契約条件（コベナンツ）の違反）。"
    },
    "definition_ko": "사전에 정의된 조건 충족 시 검토를 자동으로 중단시키는 규칙(예 — 필수 인증 미취득, 대출 약정 조건(커버넌트) 위반).",
    "why_it_matters": {
      "ko": "중단 기준 없는 검토는 표류하고 \"검토\"가 \"정당화\"로 변질된다. 낙관편향을 구조적으로 차단하는 장치다.",
      "en": "A review without kill criteria drifts, and review turns into justification. This is a structural guard against optimism bias.",
      "ja": "中止基準のない検討は漂流し、「検討」が「正当化」に変わってしまいます。楽観バイアスを構造的に防ぐ仕組みです。"
    },
    "why_it_matters_ko": "중단 기준 없는 검토는 표류하고 \"검토\"가 \"정당화\"로 변질된다. 낙관편향을 구조적으로 차단하는 장치다.",
    "category": "business",
    "aliases": [
      "중단 조건",
      "Kill Criteria 제안"
    ],
    "related": [
      "Red Team",
      "Stage Gate"
    ],
    "used_in": [
      "stage-gate-governance",
      "assumption-audit"
    ],
    "owner": "risk-officer",
    "aliases_localized": {
      "en": [
        "Conditions for stopping",
        "Kill Criteria proposal"
      ],
      "ja": [
        "中止条件",
        "Kill Criteria提案"
      ]
    }
  },
  {
    "key": "Waiver",
    "ko": "면제 요청",
    "en": "Waiver",
    "definition": {
      "ko": "필수 산출물·체크리스트 미충족 상태에서 게이트를 통과시키는 명시적 예외.",
      "en": "An explicit exception that allows a gate to pass when required artifacts or checklist items are unmet.",
      "ja": "必須成果物やチェックリストの未充足のままゲートを通過させる明示的な例外です。"
    },
    "definition_ko": "필수 산출물·체크리스트 미충족 상태에서 게이트를 통과시키는 명시적 예외.",
    "why_it_matters": {
      "ko": "예외 경로가 없으면 현장이 음성적으로 우회한다. 반드시 만료일이 있어야 하며, 같은 조항에 반복되면 규정 개정 신호다.",
      "en": "Without an exception path, the field circumvents gates informally. Every waiver must have an expiry date, and repeated waivers for the same clause signal that the rule needs amendment.",
      "ja": "例外経路がなければ現場は非公式に迂回します。必ず有効期限を設け、同じ条項で繰り返される場合は規程改正の合図です。"
    },
    "why_it_matters_ko": "예외 경로가 없으면 현장이 음성적으로 우회한다. 반드시 만료일이 있어야 하며, 같은 조항에 반복되면 규정 개정 신호다.",
    "category": "business",
    "aliases": [
      "예외 승인",
      "면제",
      "면제 승인"
    ],
    "related": [
      "Kill Criteria",
      "Interpretation Registry"
    ],
    "used_in": [
      "waiver-management"
    ],
    "owner": "compliance-officer",
    "aliases_localized": {
      "en": [
        "Exception approval",
        "Waiver",
        "Waiver approval"
      ],
      "ja": [
        "例外承認",
        "免除",
        "免除承認"
      ]
    }
  },
  {
    "key": "Interpretation Registry",
    "ko": "해석례 등록부",
    "en": "Interpretation Registry",
    "definition": {
      "ko": "“이 조항이 우리 케이스에 적용되는가”에 대한 질의·답변을 축적하는 등록부.",
      "en": "A registry that accumulates questions and answers about whether a given clause applies to our case.",
      "ja": "「この条項が当社のケースに適用されるか」という問いと答えを蓄積する登録簿です。"
    },
    "definition_ko": "“이 조항이 우리 케이스에 적용되는가”에 대한 질의·답변을 축적하는 등록부.",
    "why_it_matters": {
      "ko": "같은 질문에 다른 답이 나가는 것을 막고, 쌓이면 그 자체가 지식자산이 된다.",
      "en": "It prevents different answers to the same question, and once accumulated it becomes a knowledge asset in itself.",
      "ja": "同じ質問に異なる答えが出るのを防ぎ、蓄積そのものが知識資産になります。"
    },
    "why_it_matters_ko": "같은 질문에 다른 답이 나가는 것을 막고, 쌓이면 그 자체가 지식자산이 된다.",
    "category": "business",
    "related": [
      "Waiver"
    ],
    "used_in": [
      "interpretation-registry"
    ],
    "owner": "compliance-officer"
  },
  {
    "key": "Group Agenda",
    "ko": "그룹 안건 비교",
    "en": "Group Agenda",
    "definition": {
      "ko": "동일 심의 사이클에서 그룹 투자심의위원회에 올라온 복수 안건을 우선순위로 비교하는 뷰.",
      "en": "A view that compares multiple proposals submitted to Group IC in the same review cycle by priority.",
      "ja": "同じ審議サイクルでグループ投資委員会に上がった複数の案件を、優先順位で比較するビューです。"
    },
    "definition_ko": "동일 심의 사이클에서 그룹 투자심의위원회에 올라온 복수 안건을 우선순위로 비교하는 뷰.",
    "why_it_matters": {
      "ko": "개별 안건의 승인/부결이 아니라 한정된 자본을 두고 경쟁하는 안건들의 순위를 매기는 게 실제 목적이다.",
      "en": "The real purpose is not approving or rejecting each proposal but ranking proposals that compete for limited capital.",
      "ja": "個別案件の承認・否決ではなく、限られた資本をめぐって競合する案件の順位付けが実際の目的です。"
    },
    "why_it_matters_ko": "개별 안건의 승인/부결이 아니라 한정된 자본을 두고 경쟁하는 안건들의 순위를 매기는 게 실제 목적이다.",
    "category": "business",
    "related": [
      "Group IC"
    ],
    "used_in": [
      "portfolio-fit-assessment"
    ],
    "owner": "group-review-agent"
  },
  {
    "key": "Project",
    "ko": "프로젝트",
    "en": "Project (Deal)",
    "definition": {
      "ko": "선별된 기회가 S4~S7(진출방식 결정→사업성 분석→실사·검증→투자심사·실행)을 통과하는 실행 단위. 반드시 대상 회사(md_company)와 연결된다.",
      "en": "An execution unit through which a selected opportunity passes S4–S7 (route decision → feasibility analysis → due diligence and verification → investment review and execution). It is always linked to a target company (md_company).",
      "ja": "選別された機会がS4〜S7（進出方式の決定→事業性分析→デューデリジェンス・検証→投資審査・実行）を通過する実行単位です。必ず対象会社（md_company）と紐づきます。"
    },
    "definition_ko": "선별된 기회가 S4~S7(진출방식 결정→사업성 분석→실사·검증→투자심사·실행)을 통과하는 실행 단위. 반드시 대상 회사(md_company)와 연결된다.",
    "why_it_matters": {
      "ko": "예전에 '딜'과 '프로젝트'가 혼용되었으나 이제 UI·문서 전체에서 '프로젝트'로 통일한다. '딜'은 동의어(별칭)로만 남기고, 프로젝트 번호(project_no)가 승격 시점에 연결된다.",
      "en": "The words deal and project were once mixed, but now Project is used consistently across UI and documents. Deal remains only as a synonym (alias), and the project number (project_no) is linked at promotion.",
      "ja": "以前は「ディール」と「プロジェクト」が混用されていましたが、現在はUI・文書全体で「プロジェクト」に統一しています。「ディール」は同義語（別名）としてのみ残し、プロジェクト番号（project_no）は昇格時に紐づきます。"
    },
    "why_it_matters_ko": "예전에 '딜'과 '프로젝트'가 혼용되었으나 이제 UI·문서 전체에서 '프로젝트'로 통일한다. '딜'은 동의어(별칭)로만 남기고, 프로젝트 번호(project_no)가 승격 시점에 연결된다.",
    "category": "business",
    "aliases": [
      "딜",
      "Deal"
    ],
    "related": [
      "Opportunity"
    ],
    "used_in": [
      "stage-gate-governance",
      "deal-execution-playbook",
      "project-review"
    ],
    "owner": "process-governance-manager",
    "aliases_localized": {
      "en": [
        "Deal",
        "Deal"
      ],
      "ja": [
        "ディール",
        "Deal"
      ]
    }
  },
  {
    "key": "Opportunity",
    "ko": "기회",
    "en": "Opportunity",
    "definition": {
      "ko": "시장분석(S1)과 시너지 정합성(S3)의 Long List에서 발굴되어 발굴→평가→선별 퍼널을 통과한 사업 아이디어. 선별되면 프로젝트로 승격된다.",
      "en": "A business idea discovered in the Long List of market analysis (S1) and synergy fit (S3) that has passed the discover → assess → select funnel. Once selected, it is promoted to a Project.",
      "ja": "市場分析（S1）とシナジー整合性（S3）のLong Listで発掘され、発掘→評価→選別のファネルを通過した事業アイデアです。選別されるとプロジェクトに昇格します。"
    },
    "definition_ko": "시장분석(S1)과 시너지 정합성(S3)의 Long List에서 발굴되어 발굴→평가→선별 퍼널을 통과한 사업 아이디어. 선별되면 프로젝트로 승격된다.",
    "why_it_matters": {
      "ko": "기회는 프로젝트가 아니다(불변식",
      "en": "An opportunity is not a project (invariant #2): before promotion, project_id is NULL, and there is no project number during the selection stage (it is linked at promotion).",
      "ja": "機会はプロジェクトではありません（不変条件 #2）。昇格前は project_id は NULL で、選別段階ではプロジェクト番号がありません（昇格時に紐づけます）。"
    },
    "why_it_matters_ko": "기회는 프로젝트가 아니다(불변식",
    "category": "business",
    "aliases": [
      "사업 기회"
    ],
    "related": [
      "Project"
    ],
    "used_in": [
      "strategic-fit-screening"
    ],
    "owner": "market-intelligence-agent",
    "aliases_localized": {
      "en": [
        "Business opportunity"
      ],
      "ja": [
        "事業機会"
      ]
    }
  },
  {
    "key": "Investment Committee Package",
    "ko": "투자심의 자료",
    "en": "IC package",
    "definition": {
      "ko": "S10에서 설계한 투자 구조와 자금 조달 계획, 채택된 Business Case, DD 발견사항, RAG 제안을 한 묶음으로 정리해 S11 투자심의위원회(IC)에 올리는 자료.",
      "en": "The materials submitted to the S11 Investment Committee (IC), bundling the investment structure and financing plan designed at S10, the adopted Business Case, DD findings, and the RAG proposal.",
      "ja": "S10で設計した投資構造と資金調達計画、採用したBusiness Case、DDの指摘事項、RAG提案を一つにまとめ、S11投資委員会（IC）に提出する資料です。"
    },
    "definition_ko": "S10에서 설계한 투자 구조와 자금 조달 계획, 채택된 Business Case, DD 발견사항, RAG 제안을 한 묶음으로 정리해 S11 투자심의위원회(IC)에 올리는 자료.",
    "why_it_matters": {
      "ko": "심의 자료는 판단의 근거를 모은 것이지 결재가 아니다 — 종합 등급은 제안일 뿐이며 승인과 투자 결정은 사람이 내린다(경계",
      "en": "The IC package gathers the basis for judgement; it is not an approval. The overall grade is only a proposal, and approval and investment decisions are made by people (boundary #2).",
      "ja": "審議資料は判断の根拠を集めたものであり、決裁ではありません。総合等級は提案にすぎず、承認と投資判断は人が行います（境界 #2）。"
    },
    "why_it_matters_ko": "심의 자료는 판단의 근거를 모은 것이지 결재가 아니다 — 종합 등급은 제안일 뿐이며 승인과 투자 결정은 사람이 내린다(경계",
    "category": "business",
    "aliases": [
      "IC 자료",
      "IC package"
    ],
    "related": [
      "Stage Gate"
    ],
    "used_in": [
      "stage-gate-governance"
    ],
    "owner": "process-governance-manager",
    "aliases_localized": {
      "en": [
        "IC materials",
        "IC package"
      ],
      "ja": [
        "IC資料",
        "IC資料"
      ]
    }
  },
  {
    "key": "New Business",
    "ko": "신규 사업",
    "en": "New Business",
    "definition": {
      "ko": "지금 하지 않는 분야에 새로 진출하는 사업. 부지·설비를 새로 짓는 그린필드와 기존 기업을 인수하는 브라운필드 두 경로로 추진한다.",
      "en": "A business of newly entering a field the company does not currently operate in. It proceeds through two routes: Green Field (building sites and facilities) and Brown Field (acquiring an existing company).",
      "ja": "現在は行っていない分野に新たに進出する事業です。用地・設備を新設するグリーンフィールドと、既存企業を買収するブラウンフィールドの2つの経路で進めます。"
    },
    "definition_ko": "지금 하지 않는 분야에 새로 진출하는 사업. 부지·설비를 새로 짓는 그린필드와 기존 기업을 인수하는 브라운필드 두 경로로 추진한다.",
    "why_it_matters": {
      "ko": "이 시스템이 검토하는 대상 자체를 가리키는 말이다. 화면과 문서에서 같은 표현을 써야 같은 안건을 서로 다르게 읽는 일이 없다.",
      "en": "This term names the very subject this system reviews. Using the same wording across screens and documents prevents the same proposal from being read differently.",
      "ja": "このシステムが検討する対象そのものを指す言葉です。画面と文書で同じ表現を使うことで、同じ案件を別々に読み解くことを防ぎます。"
    },
    "why_it_matters_ko": "이 시스템이 검토하는 대상 자체를 가리키는 말이다. 화면과 문서에서 같은 표현을 써야 같은 안건을 서로 다르게 읽는 일이 없다.",
    "category": "business",
    "aliases": [
      "새로 세우는 사업"
    ],
    "related": [
      "Green Field",
      "Brown Field"
    ],
    "used_in": [
      "stage-gate-governance"
    ],
    "owner": "process-governance-manager",
    "aliases_localized": {
      "en": [
        "A newly established business"
      ],
      "ja": [
        "新たに立ち上げる事業"
      ]
    }
  },
  {
    "key": "Workforce and Organization Plan",
    "ko": "인력/조직 계획",
    "en": "Workforce and Organization Plan",
    "definition": {
      "ko": "신규 사업을 운영할 인력 규모, 필요한 직무, 조직 구성을 정리한 계획. 그린필드는 채용과 조직 신설, 브라운필드는 인수 뒤 인력 통합을 다룬다.",
      "en": "A plan covering the workforce size, required roles, and organizational structure to operate the new business. Green Field covers hiring and organization setup; Brown Field covers post-acquisition workforce integration.",
      "ja": "新規事業を運営する人員規模、必要な職務、組織構成をまとめた計画です。グリーンフィールドは採用と組織新設、ブラウンフィールドは買収後の人員統合を扱います。"
    },
    "definition_ko": "신규 사업을 운영할 인력 규모, 필요한 직무, 조직 구성을 정리한 계획. 그린필드는 채용과 조직 신설, 브라운필드는 인수 뒤 인력 통합을 다룬다.",
    "why_it_matters": {
      "ko": "인력이 갖춰지지 않으면 설비와 인허가가 준비돼도 가동이 늦어진다. 슬래시를 넣어 '인력/조직 계획'으로 한 덩어리로 쓴다.",
      "en": "Without people, operations are delayed even when facilities and permits are ready. It is written as a single phrase, Workforce and Organization Plan.",
      "ja": "人が整わなければ、設備と許認可が準備できても稼働が遅れます。一つの言葉として「Workforce and Organization Plan」と表記します。"
    },
    "why_it_matters_ko": "인력이 갖춰지지 않으면 설비와 인허가가 준비돼도 가동이 늦어진다. 슬래시를 넣어 '인력/조직 계획'으로 한 덩어리로 쓴다.",
    "category": "business",
    "aliases": [
      "인력 조직 계획",
      "인력·조직 계획"
    ],
    "related": [
      "Green Field",
      "Brown Field"
    ],
    "used_in": [
      "talent-pipeline-planning",
      "pmi-planning"
    ],
    "owner": "process-governance-manager",
    "aliases_localized": {
      "en": [
        "Workforce and organization plan",
        "Workforce and organization plan"
      ],
      "ja": [
        "人員・組織計画",
        "人員・組織計画"
      ]
    }
  },
  {
    "key": "Priority Investment Area",
    "ko": "중점 투자 분야",
    "en": "Priority Investment Area",
    "definition": {
      "ko": "그룹이나 회사가 투자 자원을 우선 배분하겠다고 정한 사업 분야.",
      "en": "A business area to which a group or company has decided to allocate investment resources first.",
      "ja": "グループまたは会社が投資資源を優先配分すると定めた事業分野です。"
    },
    "definition_ko": "그룹이나 회사가 투자 자원을 우선 배분하겠다고 정한 사업 분야.",
    "why_it_matters": {
      "ko": "안건이 중점 투자 분야에 맞는지가 전략 적합성 판단의 출발점이다. 분야에서 벗어난 안건은 더 강한 근거가 있어야 한다.",
      "en": "Whether a proposal fits a priority investment area is the starting point of the strategic fit assessment. Proposals outside those areas need stronger evidence.",
      "ja": "案件が重点投資分野に合うかどうかが、戦略適合性判断の出発点です。分野から外れた案件は、より強い根拠が必要です。"
    },
    "why_it_matters_ko": "안건이 중점 투자 분야에 맞는지가 전략 적합성 판단의 출발점이다. 분야에서 벗어난 안건은 더 강한 근거가 있어야 한다.",
    "category": "business",
    "aliases": [
      "중점 분야",
      "전략 투자 분야"
    ],
    "related": [
      "Group IC",
      "Group Agenda"
    ],
    "used_in": [
      "strategic-fit-screening",
      "portfolio-fit-assessment"
    ],
    "owner": "group-review-agent",
    "aliases_localized": {
      "en": [
        "Priority area",
        "Strategic investment area"
      ],
      "ja": [
        "重点分野",
        "戦略投資分野"
      ]
    }
  },
  {
    "key": "Status Quo Option",
    "ko": "현상 유지안",
    "en": "Status Quo Option",
    "definition": {
      "ko": "새 사업에 진출하지 않고 지금 상태를 이어 가는 선택지. 다른 안과 비교하는 기준선이 된다.",
      "en": "The option of continuing the current state without entering a new business. It serves as the baseline for comparison against other options.",
      "ja": "新規事業に進出せず、現状を続ける選択肢です。他の案と比較する基準線になります。"
    },
    "definition_ko": "새 사업에 진출하지 않고 지금 상태를 이어 가는 선택지. 다른 안과 비교하는 기준선이 된다.",
    "why_it_matters": {
      "ko": "투자안이 좋아 보여도 아무것도 하지 않는 경우보다 나은지 비교해야 한다. 현상 유지안이 빠지면 검토가 정당화로 흐르기 쉽다.",
      "en": "Even a seemingly attractive investment must be compared against doing nothing. Without the Status Quo Option, review easily slides into justification.",
      "ja": "投資案が魅力的に見えても、何もしない場合より優れているかを比較する必要があります。現状維持案が欠けると、検討が正当化に流れやすくなります。"
    },
    "why_it_matters_ko": "투자안이 좋아 보여도 아무것도 하지 않는 경우보다 나은지 비교해야 한다. 현상 유지안이 빠지면 검토가 정당화로 흐르기 쉽다.",
    "category": "business",
    "aliases": [
      "현상 유지",
      "아무것도 하지 않는 안",
      "Do Nothing"
    ],
    "related": [
      "Kill Criteria",
      "Stage Gate"
    ],
    "used_in": [
      "stage-gate-governance"
    ],
    "owner": "process-governance-manager",
    "aliases_localized": {
      "en": [
        "Maintain the status quo",
        "Option to do nothing",
        "Do Nothing"
      ],
      "ja": [
        "現状維持",
        "何もしない案",
        "Do Nothing"
      ]
    }
  },
  {
    "key": "Partnership",
    "ko": "전략 제휴",
    "en": "Partnership",
    "definition": {
      "ko": "지분 인수나 신규 설립 없이 다른 기업과 협력해 사업에 진출하는 방식(합작, 기술 제휴, 공급·판매 제휴 등). 화면에서는 '전략 제휴'로 표기한다.",
      "en": "A way to enter a business by cooperating with another company without equity acquisition or new establishment (joint venture, technology alliance, supply or sales alliance, etc.). The screen labels it Partnership.",
      "ja": "株式取得や新規設立なしに他社と協力して事業に進出する方式です（合弁、技術提携、供給・販売提携など）。画面では「Partnership」と表記します。"
    },
    "definition_ko": "지분 인수나 신규 설립 없이 다른 기업과 협력해 사업에 진출하는 방식(합작, 기술 제휴, 공급·판매 제휴 등). 화면에서는 '전략 제휴'로 표기한다.",
    "why_it_matters": {
      "ko": "자산을 적게 들이는 대신 통제력이 낮다. 통제 필요도가 높은 안건에서는 선택할 수 없는 경로가 있다. 이전 표기 '파트너십'은 별칭으로만 남긴다.",
      "en": "It requires fewer assets but gives less control. Some proposals with a high need for control cannot choose this route. The earlier wording remains only as an alias.",
      "ja": "資産負担は少ない代わりに統制力が低くなります。統制の必要性が高い案件では選べない経路があります。以前の表記は別名としてのみ残しています。"
    },
    "why_it_matters_ko": "자산을 적게 들이는 대신 통제력이 낮다. 통제 필요도가 높은 안건에서는 선택할 수 없는 경로가 있다. 이전 표기 '파트너십'은 별칭으로만 남긴다.",
    "category": "business",
    "aliases": [
      "파트너십",
      "제휴",
      "파트너십 모니터링"
    ],
    "related": [
      "Green Field",
      "Brown Field"
    ],
    "used_in": [
      "partner-sourcing-strategy",
      "jv-structuring"
    ],
    "owner": "partnership-agent",
    "aliases_localized": {
      "en": [
        "Partnership",
        "Alliance",
        "Partnership monitoring"
      ],
      "ja": [
        "パートナーシップ",
        "提携",
        "パートナーシップのモニタリング"
      ]
    }
  },
  {
    "key": "Overall Grade",
    "ko": "종합 등급",
    "en": "Overall Grade",
    "definition": {
      "ko": "6개 판정 차원을 규칙에 따라 합쳐 나온 안건 전체의 신호등 등급(Green·Amber·Red). 시스템이 제안하는 값이다.",
      "en": "The traffic-light grade (Green, Amber, Red) for the whole proposal, combining the six judgement dimensions by rule. It is a value proposed by the system.",
      "ja": "6つの判定次元をルールに従って組み合わせた、案件全体の信号機等級（Green・Amber・Red）です。システムが提案する値です。"
    },
    "definition_ko": "6개 판정 차원을 규칙에 따라 합쳐 나온 안건 전체의 신호등 등급(Green·Amber·Red). 시스템이 제안하는 값이다.",
    "why_it_matters": {
      "ko": "데이터 신뢰도가 이 등급의 상한을 정한다. 제안일 뿐이며 승인과 투자 결정은 사람이 내린다.",
      "en": "Data confidence sets the ceiling for this grade. It is only a proposal, and approval and investment decisions are made by people.",
      "ja": "データ信頼度がこの等級の上限を定めます。提案にすぎず、承認と投資判断は人が行います。"
    },
    "why_it_matters_ko": "데이터 신뢰도가 이 등급의 상한을 정한다. 제안일 뿐이며 승인과 투자 결정은 사람이 내린다.",
    "category": "business",
    "aliases": [
      "종합 판정",
      "제안 등급"
    ],
    "related": [
      "RAG Dimension",
      "Reliability Grade",
      "Stage Gate"
    ],
    "used_in": [
      "rag-scoring-framework"
    ],
    "owner": "process-governance-manager",
    "aliases_localized": {
      "en": [
        "Overall assessment",
        "Proposed grade"
      ],
      "ja": [
        "総合判定",
        "提案等級"
      ]
    }
  },
  {
    "key": "Capability Judgement Stale",
    "ko": "재판정 필요",
    "en": "Capability Judgement Stale",
    "definition": {
      "ko": "필요 역량의 달성 가능성 판정을 내린 뒤 그 근거(S3 필요 역량 정의, 브라운필드는 대상의 평가 기준 판정)가 바뀌어 기존 판정을 더는 믿을 수 없는 상태. 확정이 풀리고 이전 값은 기록으로 남으며 미판정으로 센다.",
      "en": "A state in which, after a judgment was made on whether a required capability is attainable, the underlying basis changed (the S3 required-capability definition, or for Brown Field the target evaluation criteria judgment), so the earlier judgment can no longer be trusted. Confirmation is cleared, the previous value is kept as a record, and it counts as unjudged.",
      "ja": "必要能力の達成可能性を判定した後、その根拠（S3の必要能力定義、ブラウンフィールドでは対象の評価基準判定）が変わったため、以前の判定をもう信頼できない状態です。確定が解かれ、以前の値は記録として残り、未判定として数えます。"
    },
    "definition_ko": "필요 역량의 달성 가능성 판정을 내린 뒤 그 근거(S3 필요 역량 정의, 브라운필드는 대상의 평가 기준 판정)가 바뀌어 기존 판정을 더는 믿을 수 없는 상태. 확정이 풀리고 이전 값은 기록으로 남으며 미판정으로 센다.",
    "why_it_matters": {
      "ko": "바뀐 근거 위에 예전 판정이 그대로 남으면 S8 기술적 타당성과 게이트 요약이 낡은 판정을 확정된 것처럼 보여 준다. 사람이 다시 판정해야 풀리며, 참고용 표시라 게이트나 등급을 막지 않는다.",
      "en": "If an old judgment remains on changed grounds, S8 technical feasibility and the gate summary present a stale judgment as confirmed. A person must judge again to clear it; it is an advisory marker and does not block gates or grades.",
      "ja": "変わった根拠の上に以前の判定がそのまま残ると、S8の技術的妥当性やゲート要約が古い判定を確定済みのように見せてしまいます。人が再判定して初めて解かれ、参考表示なのでゲートや等級を妨げません。"
    },
    "why_it_matters_ko": "바뀐 근거 위에 예전 판정이 그대로 남으면 S8 기술적 타당성과 게이트 요약이 낡은 판정을 확정된 것처럼 보여 준다. 사람이 다시 판정해야 풀리며, 참고용 표시라 게이트나 등급을 막지 않는다.",
    "category": "business",
    "aliases": [
      "재평가 필요",
      "재판정 필요"
    ],
    "related": [
      "Target Capability Judgement",
      "Stage Gate"
    ],
    "used_in": [
      "brownfield-feasibility",
      "greenfield-feasibility"
    ],
    "owner": "platform-lead",
    "aliases_localized": {
      "en": [
        "Reassessment needed",
        "Redetermination needed"
      ],
      "ja": [
        "再評価が必要",
        "再判定が必要"
      ]
    }
  },
  {
    "key": "Final Candidate List",
    "ko": "최종 후보 목록",
    "en": "Final Candidate List",
    "definition": {
      "ko": "브라운필드 S6에서 롱리스트(후보 전체 목록)를 필수 탈락 기준과 평가를 거쳐 좁힌 최종 후보의 목록. 이 목록이 확정된 뒤에야 S7·S8의 상세 평가가 시작된다.",
      "en": "The list of final candidates narrowed from the Long List in Brown Field S6 through mandatory elimination criteria and evaluation. Detailed evaluation in S7 and S8 starts only after this list is confirmed.",
      "ja": "ブラウンフィールドS6で、Long List（候補全体の一覧）を必須除外基準と評価によって絞り込んだ最終候補の一覧です。この一覧が確定してからS7・S8の詳細評価が始まります。"
    },
    "definition_ko": "브라운필드 S6에서 롱리스트(후보 전체 목록)를 필수 탈락 기준과 평가를 거쳐 좁힌 최종 후보의 목록. 이 목록이 확정된 뒤에야 S7·S8의 상세 평가가 시작된다.",
    "why_it_matters": {
      "ko": "목록에 든 모든 후보가 필수 탈락 기준을 통과해야 하고, 심사 종료는 사람이 검토한 판정에 근거해야 한다. 예전 '숏리스트'·'Short List' 표기는 이 용어로 통일했다.",
      "en": "Every candidate on the list must pass the mandatory elimination criteria, and closing a review must rest on a human-reviewed verdict. The earlier Short List wording was unified into this term.",
      "ja": "一覧に載るすべての候補は必須除外基準を通過する必要があり、審査終了は人がレビューした判定に基づかなければなりません。以前の「ショートリスト」という表記はこの用語に統一しました。"
    },
    "why_it_matters_ko": "목록에 든 모든 후보가 필수 탈락 기준을 통과해야 하고, 심사 종료는 사람이 검토한 판정에 근거해야 한다. 예전 '숏리스트'·'Short List' 표기는 이 용어로 통일했다.",
    "category": "business",
    "aliases": [
      "숏리스트",
      "Short List",
      "Shortlist",
      "최종 후보"
    ],
    "related": [
      "Review Completion",
      "Evaluation Target Direction",
      "AI Draft Verdict",
      "Brown Field"
    ],
    "used_in": [
      "brownfield-feasibility"
    ],
    "owner": "brownfield-agent",
    "aliases_localized": {
      "en": [
        "Shortlist",
        "Short List",
        "Shortlist",
        "Final candidate"
      ],
      "ja": [
        "ショートリスト",
        "ショートリスト",
        "ショートリスト",
        "最終候補"
      ]
    }
  },
  {
    "key": "Review Completion",
    "ko": "심사 종료",
    "en": "Review Completion",
    "definition": {
      "ko": "롱리스트의 후보 한 곳에 대한 S6 평가를 마치고 그 후보를 최종 후보 목록에 올리는 일. 사람이 검토한 판정에 근거해야 하며, 검토하지 않은 AI 초안 판정만으로는 할 수 없다.",
      "en": "Finishing the S6 evaluation of one candidate on the Long List and placing that candidate on the Final Candidate List. It must rest on a human-reviewed verdict; an unreviewed AI-draft verdict alone cannot do it.",
      "ja": "Long Listの候補1件についてのS6評価を終え、その候補を最終候補一覧に載せることです。人がレビューした判定に基づく必要があり、レビューしていないAI草案判定だけでは行えません。"
    },
    "definition_ko": "롱리스트의 후보 한 곳에 대한 S6 평가를 마치고 그 후보를 최종 후보 목록에 올리는 일. 사람이 검토한 판정에 근거해야 하며, 검토하지 않은 AI 초안 판정만으로는 할 수 없다.",
    "why_it_matters": {
      "ko": "예전의 '승격'은 기회→프로젝트 전환과 뜻이 겹쳐 혼동되므로, 후보를 최종 후보 목록에 올리는 일은 '심사 종료'로 통일했다. 기회가 프로젝트로 바뀌는 '승격'과는 다른 말이다.",
      "en": "The earlier word promotion overlapped with the meaning of changing an opportunity into a project, so placing a candidate on the Final Candidate List was unified as Review Completion. It is distinct from promoting an opportunity to a project.",
      "ja": "以前の「昇格」は機会からプロジェクトへの転換と意味が重なり紛らわしいため、候補を最終候補一覧に載せることを「審査終了」に統一しました。機会がプロジェクトになる「昇格」とは別の言葉です。"
    },
    "why_it_matters_ko": "예전의 '승격'은 기회→프로젝트 전환과 뜻이 겹쳐 혼동되므로, 후보를 최종 후보 목록에 올리는 일은 '심사 종료'로 통일했다. 기회가 프로젝트로 바뀌는 '승격'과는 다른 말이다.",
    "category": "business",
    "aliases": [
      "후보 승격",
      "최종 후보 승격",
      "숏리스트 승격"
    ],
    "related": [
      "Final Candidate List",
      "AI Draft Verdict",
      "Opportunity"
    ],
    "used_in": [
      "brownfield-feasibility"
    ],
    "owner": "brownfield-agent",
    "aliases_localized": {
      "en": [
        "Candidate promotion",
        "Promotion to final candidate",
        "Promotion to shortlist"
      ],
      "ja": [
        "候補への昇格",
        "最終候補への昇格",
        "ショートリストへの昇格"
      ]
    }
  },
  {
    "key": "Evaluation Target Direction",
    "ko": "평가 대상 방향성",
    "en": "Evaluation Target Direction",
    "definition": {
      "ko": "S6에서 후보 등록에 앞서 롱리스트가 어떤 기업을 볼지 정하는 카드. 평가할 대상의 범위·성격과 최소 커버리지를 확정해 둔다.",
      "en": "A card at S6, before candidate registration, that defines which companies the Long List will examine. It fixes the scope, nature, and minimum coverage of the targets to evaluate.",
      "ja": "S6で候補登録に先立ち、Long Listがどの企業を見るかを定めるカードです。評価対象の範囲・性格と最低カバレッジを確定します。"
    },
    "definition_ko": "S6에서 후보 등록에 앞서 롱리스트가 어떤 기업을 볼지 정하는 카드. 평가할 대상의 범위·성격과 최소 커버리지를 확정해 둔다.",
    "why_it_matters": {
      "ko": "방향이 정해지지 않으면 후보를 모을 기준이 없다. 예전 'Target Universe'·'목표 시장 정의' 표기를 이 용어로 바꿨다.",
      "en": "Without a defined direction there is no criterion for collecting candidates. The earlier Target Universe and Target Market Definition wordings were replaced by this term.",
      "ja": "方向性が定まらなければ、候補を集める基準がありません。以前の「Target Universe」「目標市場定義」という表記をこの用語に改めました。"
    },
    "why_it_matters_ko": "방향이 정해지지 않으면 후보를 모을 기준이 없다. 예전 'Target Universe'·'목표 시장 정의' 표기를 이 용어로 바꿨다.",
    "category": "business",
    "aliases": [
      "목표 시장 정의",
      "Target Universe",
      "Target Market Definition"
    ],
    "related": [
      "Final Candidate List",
      "Brown Field"
    ],
    "used_in": [
      "brownfield-feasibility"
    ],
    "owner": "brownfield-agent",
    "aliases_localized": {
      "en": [
        "Target market definition",
        "Target Universe",
        "Target Market Definition"
      ],
      "ja": [
        "対象市場の定義",
        "対象ユニバース",
        "対象市場の定義"
      ]
    }
  },
  {
    "key": "AI Draft Verdict",
    "ko": "AI 초안 판정",
    "en": "AI-draft Verdict",
    "definition": {
      "ko": "AI 평가 결과가 S6 후보 평가 항목에 곧바로 반영된 판정 가운데 사람이 아직 검토하지 않은 것(verdict_source가 ai_draft). 사람이 저장하면 사람 판정으로 바뀐다.",
      "en": "A verdict among the S6 candidate evaluation items that reflects an AI evaluation directly and has not yet been reviewed by a person (verdict_source is ai_draft). When a person saves it, it changes to a human verdict.",
      "ja": "AI評価結果がS6候補評価項目にそのまま反映された判定のうち、まだ人がレビューしていないものです（verdict_source が ai_draft）。人が保存すると人による判定に変わります。"
    },
    "definition_ko": "AI 평가 결과가 S6 후보 평가 항목에 곧바로 반영된 판정 가운데 사람이 아직 검토하지 않은 것(verdict_source가 ai_draft). 사람이 저장하면 사람 판정으로 바뀐다.",
    "why_it_matters": {
      "ko": "점수에는 반영되지만 사람이 본 판정이 아니다. 브라운필드 사전 FS와 대상 선별 게이트는 검토하지 않은 AI 초안 판정이 남아 있으면 GO를 막고 심사 종료도 허용하지 않는다.",
      "en": "It counts in the score but is not a verdict a person has seen. Brown Field pre-FS and target screening gates block GO and disallow review completion while unreviewed AI-draft verdicts remain.",
      "ja": "スコアには反映されますが、人が見た判定ではありません。ブラウンフィールド事前FSと対象選別ゲートは、未レビューのAI草案判定が残っているとGOを妨げ、審査終了も許可しません。"
    },
    "why_it_matters_ko": "점수에는 반영되지만 사람이 본 판정이 아니다. 브라운필드 사전 FS와 대상 선별 게이트는 검토하지 않은 AI 초안 판정이 남아 있으면 GO를 막고 심사 종료도 허용하지 않는다.",
    "category": "business",
    "aliases": [
      "AI 초안",
      "ai_draft"
    ],
    "related": [
      "Auto Rule Verdict",
      "Review Completion",
      "Final Candidate List"
    ],
    "used_in": [
      "brownfield-feasibility"
    ],
    "owner": "platform-lead",
    "aliases_localized": {
      "en": [
        "AI draft",
        "ai_draft"
      ],
      "ja": [
        "AI草案",
        "ai_draft"
      ]
    }
  },
  {
    "key": "Auto Rule Verdict",
    "ko": "자동 규칙 판정",
    "en": "Auto Rule Verdict",
    "definition": {
      "ko": "AI가 아니라 정해진 규칙이 결정적으로 내린 S6 후보 평가 판정(verdict_source가 auto_rule). 사람이 일괄 수락하면 사람 판정으로 바뀐다.",
      "en": "An S6 candidate evaluation verdict made deterministically by fixed rules rather than by AI (verdict_source is auto_rule). When a person accepts them in bulk, they change to human verdicts.",
      "ja": "AIではなく、定められたルールが決定的に下すS6候補評価判定です（verdict_source が auto_rule）。人が一括承認すると人による判定に変わります。"
    },
    "definition_ko": "AI가 아니라 정해진 규칙이 결정적으로 내린 S6 후보 평가 판정(verdict_source가 auto_rule). 사람이 일괄 수락하면 사람 판정으로 바뀐다.",
    "why_it_matters": {
      "ko": "규칙으로 계산된 값이라 재현할 수 있어 게이트를 막지 않는다. 막는 것은 검토하지 않은 AI 초안 판정뿐이다.",
      "en": "Because it is computed by rules and reproducible, it does not block gates. Only unreviewed AI-draft verdicts block.",
      "ja": "ルールで計算された値なので再現でき、ゲートを妨げません。妨げるのは未レビューのAI草案判定だけです。"
    },
    "why_it_matters_ko": "규칙으로 계산된 값이라 재현할 수 있어 게이트를 막지 않는다. 막는 것은 검토하지 않은 AI 초안 판정뿐이다.",
    "category": "business",
    "aliases": [
      "자동 판정",
      "auto_rule"
    ],
    "related": [
      "AI Draft Verdict",
      "Final Candidate List"
    ],
    "used_in": [
      "brownfield-feasibility"
    ],
    "owner": "platform-lead",
    "aliases_localized": {
      "en": [
        "Automatic determination",
        "auto_rule"
      ],
      "ja": [
        "自動判定",
        "auto_rule"
      ]
    }
  },
  {
    "key": "Target Capability Judgement",
    "ko": "대상별 필요 역량 점검",
    "en": "Target Capability Judgement",
    "definition": {
      "ko": "브라운필드 S7에서 최종 후보 목록 대상마다 S3 필요 역량 행에 대해 해소 방식·기대 수준·비용·기간·달성 가능성을 판정한 기록. 그린필드는 S5가 같은 판정을 맡는다. 사람이 확정하기 전까지는 확정 전 판정이다.",
      "en": "In Brown Field S7, a record for each Final Candidate List target judging resolution method, expected level, cost, duration, and attainability for each S3 required-capability row. For Green Field, S5 performs the same judgement. Until a person confirms it, it is a pre-confirmation judgement.",
      "ja": "ブラウンフィールドS7で、最終候補一覧の対象ごとにS3必要能力行の解消方法・期待水準・費用・期間・達成可能性を判定した記録です。グリーンフィールドではS5が同じ判定を担います。人が確定するまでは確定前判定です。"
    },
    "definition_ko": "브라운필드 S7에서 최종 후보 목록 대상마다 S3 필요 역량 행에 대해 해소 방식·기대 수준·비용·기간·달성 가능성을 판정한 기록. 그린필드는 S5가 같은 판정을 맡는다. 사람이 확정하기 전까지는 확정 전 판정이다.",
    "why_it_matters": {
      "ko": "어떤 대상이 유망한가는 대상마다 다르다. 판정이 대상별로 저장되어 한 대상의 변경이 다른 대상의 판정을 흔들지 않는다. S8은 선정된 대상의 판정을 읽기 전용으로 보여 줄 뿐 고치지 않는다.",
      "en": "Which target is promising differs by target. Judgements are stored per target so a change for one target does not disturb another's. S8 only shows the selected target's judgement read-only and does not edit it.",
      "ja": "どの対象が有望かは対象ごとに異なります。判定が対象別に保存されるため、一つの対象の変更が他の対象の判定を揺るがしません。S8は選定された対象の判定を読み取り専用で示すだけで、修正しません。"
    },
    "why_it_matters_ko": "어떤 대상이 유망한가는 대상마다 다르다. 판정이 대상별로 저장되어 한 대상의 변경이 다른 대상의 판정을 흔들지 않는다. S8은 선정된 대상의 판정을 읽기 전용으로 보여 줄 뿐 고치지 않는다.",
    "category": "business",
    "aliases": [
      "S7 필요 역량 점검",
      "대상별 역량 판정"
    ],
    "related": [
      "Capability Judgement Stale",
      "Brown Field",
      "Green Field"
    ],
    "used_in": [
      "brownfield-feasibility"
    ],
    "owner": "platform-lead",
    "aliases_localized": {
      "en": [
        "S7 required capability check",
        "Capability assessment by target"
      ],
      "ja": [
        "S7必要能力の点検",
        "対象別能力判定"
      ]
    }
  },
  {
    "key": "Market Share",
    "ko": "시장점유율",
    "en": "Market Share",
    "definition": {
      "ko": "시장 규모 가운데 우리 사업이 차지하는 몫. S8 사업성 분석에서는 `1년차 시장점유율`(비율)에 시장 규모를 곱해 첫해 매출을 추정한다.",
      "en": "Our business's share of the market size. In S8 feasibility analysis, first-year revenue is estimated by multiplying the market size by the first-year market share ratio.",
      "ja": "市場規模のうち当社事業が占める割合です。S8事業性分析では、「1年目市場シェア」（比率）に市場規模を掛けて初年度売上を推計します。"
    },
    "definition_ko": "시장 규모 가운데 우리 사업이 차지하는 몫. S8 사업성 분석에서는 `1년차 시장점유율`(비율)에 시장 규모를 곱해 첫해 매출을 추정한다.",
    "why_it_matters": {
      "ko": "직접 시장 데이터가 없는 신규 사업에서는 첫해 매출이 이 가정 하나에 크게 좌우된다. 사람이 확정한 값인지 기본값인지 출처를 함께 확인해야 한다.",
      "en": "For a new business without direct market data, first-year revenue depends heavily on this one assumption. Check the source and whether the value is human-confirmed or a default.",
      "ja": "直接的な市場データがない新規事業では、初年度売上がこの1つの仮定に大きく左右されます。人が確定した値か既定値か、出典と併せて確認する必要があります。"
    },
    "why_it_matters_ko": "직접 시장 데이터가 없는 신규 사업에서는 첫해 매출이 이 가정 하나에 크게 좌우된다. 사람이 확정한 값인지 기본값인지 출처를 함께 확인해야 한다.",
    "category": "business",
    "aliases": [
      "1년차 시장점유율"
    ],
    "related": [
      "Green Field"
    ],
    "used_in": [
      "greenfield-feasibility"
    ],
    "owner": "valuation-agent",
    "aliases_localized": {
      "en": [
        "1st-year market share"
      ],
      "ja": [
        "1年目の市場シェア"
      ]
    }
  },
  {
    "key": "Countersign",
    "ko": "두 번째 검토",
    "en": "Second review",
    "aliases": [
      "Countersign",
      "IC 연서",
      "연서",
      "두 번째 검토자 확인",
      "두 번째 검토자",
      "countersign",
      "카운터사인"
    ],
    "definition": {
      "ko": "법인·그룹 투자심의위원회 GO를 기록한 사람이 아닌 다른 검토자가 그 GO의 효력을 정하는 절차. 해당 투자심의 검토자 권한을 가진 다른 사용자가 승인·조건부 승인·반려·재상정을 위해 돌려보냄 중 하나를 사유와 함께 기록한다. 이 전까지 GO는 '두 번째 검토자 확인 대기' 상태다.",
      "en": "The procedure by which a reviewer other than the person who recorded a legal-entity or group IC GO determines the effect of that GO. Another user with reviewer authority for that IC records one of approve, approve with conditions, return, or resubmit with a reason. Until then, the GO is pending second-reviewer confirmation.",
      "ja": "法人・グループ投資委員会のGOを記録した人以外のレビュー者が、そのGOの効力を定める手続きです。当該投資委員会のレビュー権限を持つ別のユーザーが、承認・条件付き承認・差し戻し・再上程のいずれかを理由とともに記録します。それまではGOは「第二レビュー者確認待ち」の状態です。"
    },
    "definition_ko": "법인·그룹 투자심의위원회 GO를 기록한 사람이 아닌 다른 검토자가 그 GO의 효력을 정하는 절차. 해당 투자심의 검토자 권한을 가진 다른 사용자가 승인·조건부 승인·반려·재상정을 위해 돌려보냄 중 하나를 사유와 함께 기록한다. 이 전까지 GO는 '두 번째 검토자 확인 대기' 상태다.",
    "why_it_matters": {
      "ko": "확인 대기 중인 GO는 GO로 세지 않는다 — 다음 게이트 진입과 S11 진행이 모두 막힌다. 같은 사람이 기록과 검토를 모두 하려 하면 거절된다(403 checker_must_differ). 조건부 승인에는 조건을 한 가지 이상 붙여야 한다. AI 에이전트는 이 권한을 가질 수 없다(경계",
      "en": "A GO pending confirmation does not count as GO: entry to the next gate and S11 progress are both blocked. If the same person tries to record and review, it is rejected (403 checker_must_differ). Conditional approval requires at least one condition. AI agents cannot hold this authority (boundary #1).",
      "ja": "確認待ちのGOはGOとして数えません。次のゲートへの進入とS11の進行がともに止まります。同じ人が記録とレビューの両方をしようとすると拒否されます（403 checker_must_differ）。条件付き承認には条件を1つ以上付ける必要があります。AIエージェントはこの権限を持てません（境界 #1）。"
    },
    "why_it_matters_ko": "확인 대기 중인 GO는 GO로 세지 않는다 — 다음 게이트 진입과 S11 진행이 모두 막힌다. 같은 사람이 기록과 검토를 모두 하려 하면 거절된다(403 checker_must_differ). 조건부 승인에는 조건을 한 가지 이상 붙여야 한다. AI 에이전트는 이 권한을 가질 수 없다(경계",
    "category": "business",
    "source": "ADR-0186 D6; neb-policy 2.9",
    "related": [
      "Maker Checker Separation",
      "Condition Precedent",
      "Entity IC",
      "Group IC",
      "Reconfirmation Requirement"
    ],
    "used_in": [
      "two-tier-approval-chain",
      "stage-gate-governance"
    ],
    "owner": "process-governance-manager",
    "aliases_localized": {
      "en": [
        "Countersign",
        "IC countersignature",
        "Countersignature",
        "Second reviewer confirmation",
        "Second reviewer",
        "countersign",
        "Countersign"
      ],
      "ja": [
        "連署",
        "IC連署",
        "連署",
        "二番目のレビュー担当者による確認",
        "二番目のレビュー担当者",
        "countersign",
        "カウンターサイン"
      ]
    }
  },
  {
    "key": "Maker Checker Separation",
    "ko": "기록자·확인자 분리",
    "en": "Maker/Checker Separation",
    "aliases": [
      "maker/checker",
      "maker-checker",
      "기록자와 확인자 분리",
      "작성자·승인자 분리"
    ],
    "definition": {
      "ko": "같은 사람이 결정을 기록하고 그 결정을 확인하지 못하게 나누는 원칙. 투자심의 GO는 기록한 사람(기록자)과 다른 사람(확인자)이 두 번째 검토로 확인해야 효력이 생긴다. 재확인 요건을 해제하는 사람도 해당 프로젝트의 투자심의 결정을 기록한 사람일 수 없다.",
      "en": "The principle of separating the person who records a decision from the person who checks it. An IC GO takes effect only when a person other than the recorder confirms it in a second review. A person who lifts a reconfirmation requirement also cannot be the person who recorded that project's IC decision.",
      "ja": "同じ人が決定を記録し、その決定を確認できないように分ける原則です。投資委員会のGOは、記録した人（記録者）とは別の人（確認者）が第二レビューで確認して初めて効力を持ちます。再確認要件を解除する人も、当該プロジェクトの投資委員会決定を記録した人ではいけません。"
    },
    "definition_ko": "같은 사람이 결정을 기록하고 그 결정을 확인하지 못하게 나누는 원칙. 투자심의 GO는 기록한 사람(기록자)과 다른 사람(확인자)이 두 번째 검토로 확인해야 효력이 생긴다. 재확인 요건을 해제하는 사람도 해당 프로젝트의 투자심의 결정을 기록한 사람일 수 없다.",
    "why_it_matters": {
      "ko": "이 분리 이전에는 한 사용자가 모든 투자심의 결정을 혼자 기록해도 막을 방법이 없었다(2026-10-26 점검 지적 C1). 강제를 켜려면 해당 역할의 검토자 권한 보유자가 2명 이상이어야 한다.",
      "en": "Before this separation, there was no way to stop one user from recording every IC decision alone (review finding C1, 2026-10-26). To enable enforcement, the role must have at least two users holding reviewer authority.",
      "ja": "この分離以前は、1人のユーザーがすべての投資委員会決定を単独で記録しても止める方法がありませんでした（2026-10-26点検の指摘C1）。強制を有効にするには、当該役割のレビュー権限保有者が2人以上必要です。"
    },
    "why_it_matters_ko": "이 분리 이전에는 한 사용자가 모든 투자심의 결정을 혼자 기록해도 막을 방법이 없었다(2026-10-26 점검 지적 C1). 강제를 켜려면 해당 역할의 검토자 권한 보유자가 2명 이상이어야 한다.",
    "category": "business",
    "source": "ADR-0186 D6 and owner decision O-1",
    "related": [
      "Countersign",
      "Reconfirmation Requirement",
      "Entity IC",
      "Group IC"
    ],
    "used_in": [
      "two-tier-approval-chain"
    ],
    "owner": "process-governance-manager",
    "aliases_localized": {
      "en": [
        "maker/checker",
        "maker-checker",
        "Separation of recorder and verifier",
        "Separation of author and approver"
      ],
      "ja": [
        "maker/checker",
        "maker-checker",
        "記録者と確認者の分離",
        "作成者と承認者の分離"
      ]
    }
  },
  {
    "key": "Divergence Reason",
    "ko": "AI 권고와 다른 결정 사유",
    "en": "Divergence Reason",
    "aliases": [
      "다른 결정 사유",
      "권고와 다른 이유",
      "divergence_reason",
      "divergence"
    ],
    "definition": {
      "ko": "게이트 브리프에서 AI가 권고한 결정(GO·HOLD·KILL)과 사람이 내린 결정이 다를 때 결정한 사람이 직접 적는 이유. 화면 질문은 'AI 권고와 결정이 다른 이유는 무엇입니까?'이다. AI 권고와 함께 결정 기록에 저장되며, 시스템이 사람의 결정을 바꾸는 일은 없다.",
      "en": "When the decision a person makes differs from the decision recommended by AI in the gate brief (GO, HOLD, KILL), the reason the decider writes directly. The screen asks: Why is your decision different from the AI recommendation? It is stored in the decision record together with the AI recommendation; the system never changes a person's decision.",
      "ja": "ゲートブリーフでAIが推奨した決定（GO・HOLD・KILL）と人が下した決定が異なるとき、決定した人が自ら記す理由です。画面の問いは「AIの推奨と決定が異なる理由は何ですか」です。AIの推奨とともに決定記録に保存され、システムが人の決定を変えることはありません。"
    },
    "definition_ko": "게이트 브리프에서 AI가 권고한 결정(GO·HOLD·KILL)과 사람이 내린 결정이 다를 때 결정한 사람이 직접 적는 이유. 화면 질문은 'AI 권고와 결정이 다른 이유는 무엇입니까?'이다. AI 권고와 함께 결정 기록에 저장되며, 시스템이 사람의 결정을 바꾸는 일은 없다.",
    "why_it_matters": {
      "ko": "AI 권고와 다른 GO는 사유 없이 기록할 수 없다(422 divergence_reason_required). HOLD와 KILL은 막지 않고 기록한다. 브리프를 만들지 않았다면 권고는 '없음'으로 저장되고 사유는 요구하지 않는다. 사유의 실질은 기계적으로 검사한다(글자 수·토큰 수 등). 불일치 횟수는 거버넌스 지표와 S1·S2 기준 비율 환류에 쓰인다.",
      "en": "A GO that differs from the AI recommendation cannot be recorded without a reason (422 divergence_reason_required). HOLD and KILL are recorded without being blocked. If no brief was produced, the recommendation is stored as none and no reason is required. The substance of the reason is checked mechanically (character and token counts, etc.). Divergence counts feed governance metrics and S1/S2 base-rate feedback.",
      "ja": "AI推奨と異なるGOは、理由なしには記録できません（422 divergence_reason_required）。HOLDとKILLは妨げずに記録します。ブリーフを作っていなければ推奨は「なし」として保存され、理由は求めません。理由の実質は文字数・トークン数などで機械的に検査します。不一致回数はガバナンス指標やS1・S2の基準率フィードバックに使われます。"
    },
    "why_it_matters_ko": "AI 권고와 다른 GO는 사유 없이 기록할 수 없다(422 divergence_reason_required). HOLD와 KILL은 막지 않고 기록한다. 브리프를 만들지 않았다면 권고는 '없음'으로 저장되고 사유는 요구하지 않는다. 사유의 실질은 기계적으로 검사한다(글자 수·토큰 수 등). 불일치 횟수는 거버넌스 지표와 S1·S2 기준 비율 환류에 쓰인다.",
    "category": "business",
    "source": "ADR-0186 D9 (M16), D2",
    "related": [
      "Gate Snapshot Acknowledgement",
      "Stage Gate",
      "Base Rate"
    ],
    "used_in": [
      "stage-gate-governance",
      "decision-record"
    ],
    "owner": "process-governance-manager",
    "aliases_localized": {
      "en": [
        "Reason for a different decision",
        "Reason for diverging from the recommendation",
        "divergence_reason",
        "divergence"
      ],
      "ja": [
        "異なる決定をした理由",
        "推奨と異なる理由",
        "divergence_reason",
        "divergence"
      ]
    }
  },
  {
    "key": "Gate Snapshot Acknowledgement",
    "ko": "결정 전 상태 확인",
    "en": "Gate Snapshot Acknowledgement",
    "aliases": [
      "게이트 스냅샷 확인",
      "스냅샷 확인",
      "스냅샷 확인 사유",
      "확인 사유",
      "snapshot acknowledgement",
      "acknowledgement",
      "확인할 항목"
    ],
    "definition": {
      "ko": "게이트 GO를 기록하기 전에 서버가 그 시점의 상태(중단 기준 결과, RAG 등급과 데이터 신뢰도 상한, 검증 완료 여부, WACC 확정 여부, 면제, AI 권고)를 계산해 해시와 함께 저장한 '스냅샷'을 보고, 결정하는 사람이 항목별로 사유를 적어 확인하는 절차. 결정 요청에는 스냅샷 해시와 확인 사유가 함께 실린다.",
      "en": "Before recording a gate GO, the server computes the state at that moment (kill criteria results, RAG grade and data-confidence ceiling, verification completion, WACC confirmation, waivers, AI recommendation) and stores a snapshot with a hash; the decider reviews it and acknowledges item by item with reasons. The decision request carries the snapshot hash and acknowledgement reasons.",
      "ja": "ゲートGOを記録する前に、サーバーがその時点の状態（中止基準の結果、RAG等級とデータ信頼度の上限、検証完了状況、WACC確定状況、免除、AI推奨）を計算し、ハッシュとともに保存した「スナップショット」を確認して、決定する人が項目ごとに理由を記して確認する手続きです。決定リクエストにはスナップショットのハッシュと確認理由が含まれます。"
    },
    "definition_ko": "게이트 GO를 기록하기 전에 서버가 그 시점의 상태(중단 기준 결과, RAG 등급과 데이터 신뢰도 상한, 검증 완료 여부, WACC 확정 여부, 면제, AI 권고)를 계산해 해시와 함께 저장한 '스냅샷'을 보고, 결정하는 사람이 항목별로 사유를 적어 확인하는 절차. 결정 요청에는 스냅샷 해시와 확인 사유가 함께 실린다.",
    "why_it_matters": {
      "ko": "시스템이 GO를 대신 막거나 승인하지 않고, 충돌하는 사실을 넘어갈 수 없게 기록에 남긴다(경계",
      "en": "The system neither blocks nor approves GO on a person's behalf; it leaves conflicting facts in the record so they cannot be passed over silently (boundary #2). Items requiring reasons include unevaluated kill criteria, Red grade, missing grade, and unfinished mandatory items. If the state changes during review, the request is rejected (409 snapshot_stale) and the decider must review a fresh snapshot. Policy-binding items (a triggered kill criterion, missing mandatory verification, unconfirmed WACC, unconfirmed certification transferability) are blockers that cannot be waived with a reason. HOLD and KILL can always be recorded.",
      "ja": "システムがGOを代わりに止めたり承認したりせず、衝突する事実を越えられないよう記録に残します（境界 #2）。理由が必要な項目は、評価できなかった中止基準、赤等級、等級なし、完了していない必須項目などです。レビュー中に状態が変わると拒否され（409 snapshot_stale）、新しく作り直したスナップショットを再確認します。政策上拘束力のある項目（発動した中止基準、必須検証の欠落、WACC未確定、認証承継未確認）は理由で越えられない「阻害要因」です。HOLDとKILLは常に記録できます。"
    },
    "why_it_matters_ko": "시스템이 GO를 대신 막거나 승인하지 않고, 충돌하는 사실을 넘어갈 수 없게 기록에 남긴다(경계",
    "category": "business",
    "source": "ADR-0186 D1, D2, D3",
    "related": [
      "Divergence Reason",
      "Kill Criteria",
      "WACC Confirmation",
      "Condition Precedent",
      "Overall Grade"
    ],
    "used_in": [
      "stage-gate-governance",
      "decision-record"
    ],
    "owner": "process-governance-manager",
    "aliases_localized": {
      "en": [
        "Gate snapshot acknowledgement",
        "Snapshot acknowledgement",
        "Reason for snapshot acknowledgement",
        "Reason for acknowledgement",
        "snapshot acknowledgement",
        "acknowledgement",
        "Items to acknowledge"
      ],
      "ja": [
        "ゲートスナップショットの確認",
        "スナップショットの確認",
        "スナップショットの確認理由",
        "確認理由",
        "スナップショットの確認",
        "確認",
        "確認する項目"
      ]
    }
  },
  {
    "key": "Condition Precedent",
    "ko": "투자심의 선행 조건",
    "en": "Conditions Precedent",
    "aliases": [
      "선행 조건",
      "선행조건",
      "열린 조건",
      "투자심의 선행 조건",
      "condition precedent",
      "CP",
      "condition_precedent"
    ],
    "definition": {
      "ko": "투자심의 GO나 두 번째 검토에 붙은, 추적하고 해소해야 하는 조건(조건 내용, 해소 시점, 담당 역할, 상태). 해소 시점은 '그룹 투자심의위원회 개최 전', '설립 완료 전', '거래 종결 전' 중 하나이며 상태는 열림·해소·철회다. 기록한 사람이나 조건을 만든 사람이 아닌 다른 검토자가 해소하고, 닫을 때는 근거를 남긴다.",
      "en": "A condition attached to an IC GO or second review that must be tracked and resolved (condition text, resolution timing, responsible role, status). Resolution timing is one of before the Group IC meeting, before establishment completion, or before deal closing; status is open, resolved, or withdrawn. A reviewer other than the recorder or condition creator resolves it, leaving evidence when closing it.",
      "ja": "投資委員会のGOや第二レビューに付いた、追跡して解消する必要のある条件です（条件内容、解消時期、担当役割、状態）。解消時期は「グループ投資委員会開催前」「設立完了前」「取引完了前」のいずれかで、状態は未解消・解消・撤回です。記録した人や条件を作った人以外のレビュー者が解消し、閉じるときは根拠を残します。"
    },
    "definition_ko": "투자심의 GO나 두 번째 검토에 붙은, 추적하고 해소해야 하는 조건(조건 내용, 해소 시점, 담당 역할, 상태). 해소 시점은 '그룹 투자심의위원회 개최 전', '설립 완료 전', '거래 종결 전' 중 하나이며 상태는 열림·해소·철회다. 기록한 사람이나 조건을 만든 사람이 아닌 다른 검토자가 해소하고, 닫을 때는 근거를 남긴다.",
    "why_it_matters": {
      "ko": "열린 조건이 있으면 S11을 끝낼 수 없고 그룹 투자심의위원회 GO도 기록할 수 없다. 실제로 브라운필드 한 건이 DD HOLD 뒤에 추적 가능한 조건 없이 법인·그룹 GO를 받은 일이 이 장치의 계기였다. 한번 기록한 조건 행은 고치지 않는다.",
      "en": "While any condition is open, S11 cannot be completed and a Group IC GO cannot be recorded. The trigger was a real Brown Field case that received entity and group GO after a DD HOLD without any tracked condition. A recorded condition row is never edited.",
      "ja": "未解消の条件があるとS11を終えられず、グループ投資委員会のGOも記録できません。実際にブラウンフィールドの1件が、DDのHOLD後に追跡可能な条件なしで法人・グループのGOを受けたことが、この仕組みのきっかけでした。一度記録した条件行は修正しません。"
    },
    "why_it_matters_ko": "열린 조건이 있으면 S11을 끝낼 수 없고 그룹 투자심의위원회 GO도 기록할 수 없다. 실제로 브라운필드 한 건이 DD HOLD 뒤에 추적 가능한 조건 없이 법인·그룹 GO를 받은 일이 이 장치의 계기였다. 한번 기록한 조건 행은 고치지 않는다.",
    "category": "business",
    "source": "ADR-0186 D4; neb-policy 2.10",
    "related": [
      "Countersign",
      "Gate Snapshot Acknowledgement",
      "Entity IC",
      "Group IC",
      "Reconfirmation Requirement"
    ],
    "used_in": [
      "stage-gate-governance",
      "two-tier-approval-chain"
    ],
    "owner": "process-governance-manager",
    "aliases_localized": {
      "en": [
        "Condition precedent",
        "Condition precedent",
        "Open condition",
        "Condition precedent to investment review",
        "condition precedent",
        "CP",
        "condition_precedent"
      ],
      "ja": [
        "先行条件",
        "先行条件",
        "未解決の条件",
        "投資審議の先行条件",
        "先行条件",
        "CP",
        "condition_precedent"
      ]
    }
  },
  {
    "key": "Reconfirmation Requirement",
    "ko": "재확인 요건",
    "en": "Reconfirmation Requirement",
    "aliases": [
      "재확인 요구",
      "재확인 필요",
      "재확인 요건 해제",
      "reconfirmation requirement",
      "reconfirmation_required"
    ],
    "definition": {
      "ko": "이전 게이트 규칙으로 기록된 프로젝트가 새로 쓰이기 전에 사람이 다시 확인해야 하는 항목 묶음(예 — WACC·허들 확정, 투자심의 GO의 두 번째 검토, 필수 DD 항목 '해당 없음'의 두 번째 확인). 열려 있는 동안은 새 GO 기록과 사업성 케이스 채택이 거절된다(409 reconfirmation_required). 해제는 모든 항목이 충족됐을 때 투자심의 검토자 권한 보유자가 사유와 함께 한다.",
      "en": "A group of items a person must reconfirm before a project recorded under earlier gate rules can be used again (for example, confirming WACC and hurdle rate, second review of an IC GO, second confirmation of not-applicable on a mandatory DD item). While open, new GO records and business case adoption are rejected (409 reconfirmation_required). A holder of IC reviewer authority lifts it with a reason once every item is satisfied.",
      "ja": "以前のゲート規則で記録されたプロジェクトを再び使う前に、人が再確認すべき項目のまとまりです（例：WACC・ハードル確定、投資委員会GOの第二レビュー、必須DD項目の「該当なし」の第二確認）。開いている間は、新しいGOの記録と事業性ケースの採用が拒否されます（409 reconfirmation_required）。解除は全項目が満たされたとき、投資委員会レビュー権限を持つ者が理由とともに行います。"
    },
    "definition_ko": "이전 게이트 규칙으로 기록된 프로젝트가 새로 쓰이기 전에 사람이 다시 확인해야 하는 항목 묶음(예 — WACC·허들 확정, 투자심의 GO의 두 번째 검토, 필수 DD 항목 '해당 없음'의 두 번째 확인). 열려 있는 동안은 새 GO 기록과 사업성 케이스 채택이 거절된다(409 reconfirmation_required). 해제는 모든 항목이 충족됐을 때 투자심의 검토자 권한 보유자가 사유와 함께 한다.",
    "why_it_matters": {
      "ko": "규칙이 강화되기 전의 기록을 그대로 쓰면 새 규칙의 취지가 무너진다. HOLD와 KILL은 막지 않고, 두 번째 검토만 남았다면 투자심의 GO는 허용한다. 해제하는 사람은 그 프로젝트의 투자심의 결정을 기록한 사람이 아니어야 한다. S11 기준선 변경 때 뜨는 '재확정 필요'와는 다른 장치다.",
      "en": "Using records from before a rule was strengthened defeats the purpose of the new rule. HOLD and KILL are not blocked, and an IC GO is allowed if only the second review remains. The person lifting it must not be the person who recorded that project's IC decision. It is a different mechanism from the reconfirmation-required notice that appears when the S11 baseline changes.",
      "ja": "規則が強化される前の記録をそのまま使うと、新規則の趣旨が損なわれます。HOLDとKILLは妨げず、第二レビューだけが残っていれば投資委員会GOは許可します。解除する人は、そのプロジェクトの投資委員会決定を記録した人であってはいけません。S11基準線の変更時に出る「再確定必要」とは別の仕組みです。"
    },
    "why_it_matters_ko": "규칙이 강화되기 전의 기록을 그대로 쓰면 새 규칙의 취지가 무너진다. HOLD와 KILL은 막지 않고, 두 번째 검토만 남았다면 투자심의 GO는 허용한다. 해제하는 사람은 그 프로젝트의 투자심의 결정을 기록한 사람이 아니어야 한다. S11 기준선 변경 때 뜨는 '재확정 필요'와는 다른 장치다.",
    "category": "business",
    "source": "ADR-0186 P5 (migration 0179); docs/runbooks/legacy-record-reconfirmation.md",
    "related": [
      "Countersign",
      "Maker Checker Separation",
      "WACC Confirmation",
      "Condition Precedent"
    ],
    "used_in": [
      "stage-gate-governance",
      "compliance-monitoring"
    ],
    "owner": "process-governance-manager",
    "aliases_localized": {
      "en": [
        "Reconfirmation request",
        "Reconfirmation required",
        "Removal of reconfirmation requirement",
        "reconfirmation requirement",
        "reconfirmation_required"
      ],
      "ja": [
        "再確認要求",
        "再確認が必要",
        "再確認要件の解除",
        "再確認要件",
        "reconfirmation_required"
      ]
    }
  },
  {
    "key": "External Reference",
    "ko": "외부 참조",
    "en": "External Reference",
    "aliases": [
      "외부 참조 레코드",
      "externally recorded reference",
      "market_external_reference"
    ],
    "definition": {
      "ko": "사람이 특정 산업·시장 범위에 대해 직접 기록한 외부 시장 규모·성장률 참조 레코드. 출처 이름(source_label), URL, 시장 범위(국내/해외), 기준연도·기준 규모, 목표연도, 외부 규모 또는 CAGR을 담아 market_external_reference에 저장한다.",
      "en": "An external market-size or growth-rate reference record that a person directly records for a specific industry or market scope. It stores source name (source_label), URL, market scope (domestic or overseas), base year and base size, target year, and external size or CAGR in market_external_reference.",
      "ja": "特定の産業・市場範囲について人が直接記録する外部市場規模・成長率の参照レコードです。出典名（source_label）、URL、市場範囲（国内・海外）、基準年・基準規模、目標年、外部規模またはCAGRを market_external_reference に保存します。"
    },
    "definition_ko": "사람이 특정 산업·시장 범위에 대해 직접 기록한 외부 시장 규모·성장률 참조 레코드. 출처 이름(source_label), URL, 시장 범위(국내/해외), 기준연도·기준 규모, 목표연도, 외부 규모 또는 CAGR을 담아 market_external_reference에 저장한다.",
    "why_it_matters": {
      "ko": "S1은 검증 가능한 외부 근거 없이는 버전을 저장하지 않으므로(ADR-0219), 이 레코드가 사람이 근거를 기록하는 정식 통로다. 기준연도·기준 규모·시장 범위가 빠진 옛 참조는 백필하지 않고 reference_legacy_incomplete로 폐쇄 실패하며, 폐기는 삭제가 아니라 슈퍼시드(은퇴)라 이력이 남는다. 어떤 참조가 실제로 쓰였는지는 /flows와 리포트 배지로 확인한다.",
      "en": "Because S1 does not save a version without verifiable external evidence (ADR-0219), this record is the formal channel for a person to record evidence. Old references missing base year, base size, or market scope are not backfilled and fail as reference_legacy_incomplete; retirement is a supersede, not deletion, so history remains. Which reference was actually used is visible in /flows and report badges.",
      "ja": "S1は検証可能な外部根拠なしにはバージョンを保存しないため（ADR-0219）、このレコードが人が根拠を記録する正式な経路です。基準年・基準規模・市場範囲が欠けた旧参照はバックフィルせず、reference_legacy_incomplete として失敗し、廃棄は削除ではなくスーパーシード（退役）なので履歴が残ります。どの参照が実際に使われたかは /flows とレポートのバッジで確認します。"
    },
    "why_it_matters_ko": "S1은 검증 가능한 외부 근거 없이는 버전을 저장하지 않으므로(ADR-0219), 이 레코드가 사람이 근거를 기록하는 정식 통로다. 기준연도·기준 규모·시장 범위가 빠진 옛 참조는 백필하지 않고 reference_legacy_incomplete로 폐쇄 실패하며, 폐기는 삭제가 아니라 슈퍼시드(은퇴)라 이력이 남는다. 어떤 참조가 실제로 쓰였는지는 /flows와 리포트 배지로 확인한다.",
    "category": "business",
    "source": "ADR-0219, ADR-0221; app/web-next/app/api/market-overview/industry/[industryId]/external-reference/route.ts",
    "related": [
      "Data-Source Acquisition",
      "S1 Source-Domain Registry"
    ],
    "used_in": [
      "market-data-pipeline"
    ],
    "owner": "market-intelligence-agent",
    "aliases_localized": {
      "en": [
        "External reference record",
        "externally recorded reference",
        "market_external_reference"
      ],
      "ja": [
        "外部参照レコード",
        "外部に記録された参照",
        "market_external_reference"
      ]
    }
  },
  {
    "key": "Region Adjustment Notes",
    "ko": "권역 조정 비고",
    "en": "Region Adjustment Notes",
    "aliases": [
      "조정 비고",
      "권역 비고",
      "비고 행",
      "shared region notes",
      "주요 조정 공통 조항"
    ],
    "definition": {
      "ko": "S1 시장 리포트의 권역 배분 표에서 행마다 반복되는 공통 조항(앵커 기준선 셀 구성 문장, 웹 발췌 맥락 기반 LLM 추정, 검증 전, 근거 미제공 안내 등)을 표 하단 비고(tfoot) 한 줄로 모으고, 각 행에는 그 권역 고유 조항만 남기는 표시 규칙.",
      "en": "A display rule in the S1 market report's region allocation table: common clauses repeated in each row (anchor baseline cell sentence, LLM estimate from web excerpt context, unverified, no-evidence notice, etc.) are collected into a single footnote row (tfoot) under the table, leaving only clauses unique to each region in each row.",
      "ja": "S1市場レポートの地域配分表で、各行に繰り返される共通の文言（アンカー基準線セルの構成文、Web抜粋の文脈に基づくLLM推計、検証前、根拠未提供の案内など）を表の下部の注記（tfoot）1行にまとめ、各行にはその地域固有の文言だけを残す表示ルールです。"
    },
    "definition_ko": "S1 시장 리포트의 권역 배분 표에서 행마다 반복되는 공통 조항(앵커 기준선 셀 구성 문장, 웹 발췌 맥락 기반 LLM 추정, 검증 전, 근거 미제공 안내 등)을 표 하단 비고(tfoot) 한 줄로 모으고, 각 행에는 그 권역 고유 조항만 남기는 표시 규칙.",
    "why_it_matters": {
      "ko": "같은 문장이 여러 행에 반복되면 표를 훑기 어렵고 권역별 차이가 묻힌다. 두 행 이상 그리고 절반 이상에서 나타난 조각만 공통으로 올려 우연히 같은 가중치 값이 비고로 끌려 올라가지 않게 하고, 모델 문장은 원래 구분자를 유지한 채 그 행에 남긴다. 공통 조항이 없으면 비고 행을 만들지 않으며, 저장된 조정 문장은 바꾸지 않는다(표시 전용).",
      "en": "Repeating the same sentence across rows makes the table hard to scan and hides regional differences. Only fragments appearing in two or more rows and in at least half of rows are lifted as common, so a coincidental equal weight value is not pulled into the note; model sentences remain in their row with the original separator. No footnote row is created when there are no common clauses, and stored adjustment sentences are not changed (display only).",
      "ja": "同じ文が複数の行に繰り返されると表を読みにくく、地域ごとの違いが埋もれます。2行以上かつ半数以上の行に現れた断片だけを共通として上げ、偶然同じ重み値が注記に引き上げられないようにします。モデルの文は元の区切り文字を保ったままその行に残します。共通文言がなければ注記行は作らず、保存済みの調整文は変更しません（表示専用）。"
    },
    "why_it_matters_ko": "같은 문장이 여러 행에 반복되면 표를 훑기 어렵고 권역별 차이가 묻힌다. 두 행 이상 그리고 절반 이상에서 나타난 조각만 공통으로 올려 우연히 같은 가중치 값이 비고로 끌려 올라가지 않게 하고, 모델 문장은 원래 구분자를 유지한 채 그 행에 남긴다. 공통 조항이 없으면 비고 행을 만들지 않으며, 저장된 조정 문장은 바꾸지 않는다(표시 전용).",
    "category": "business",
    "source": "design 2026-12-15-s1-region-adjustment-notes-display; app/web-next/lib/region-adjustment-display.ts",
    "related": [
      "Market Share"
    ],
    "used_in": [
      "systematic-market-sizing"
    ],
    "owner": "frontend-engineer",
    "aliases_localized": {
      "en": [
        "Adjustment notes",
        "Region notes",
        "Notes row",
        "shared region notes",
        "Common provisions for major adjustments"
      ],
      "ja": [
        "調整備考",
        "地域備考",
        "備考行",
        "共通の地域備考",
        "主要調整の共通条項"
      ]
    }
  },
  {
    "key": "WACC",
    "ko": "가중평균자본비용",
    "en": "Weighted Average Cost of Capital",
    "definition": {
      "ko": "부채와 자본의 조달비용을 가중평균한 할인율.",
      "en": "The discount rate formed by the weighted average of debt and equity funding costs.",
      "ja": "負債と資本の調達コストを加重平均した割引率です。"
    },
    "definition_ko": "부채와 자본의 조달비용을 가중평균한 할인율.",
    "why_it_matters": {
      "ko": "직접 입력(user)과 CAPM 구성요소 입력(ADR-0115) 두 모드를 지원한다. CAPM 모드는 시장 통용 수치(AlphaSpread, 한국은행 ECOS 등)를 출처·기준일과 함께 인용(live)하거나, 인용값이 없으면 산식(Rf + β×ERP, 신용등급 가산금리)으로 유도하며 베타는 시장 대비 변동성 추정(회귀 R²·연율화 변동성)을 동반한다. 구성요소는 wacc.* 가정 키로 저장되고 산식 분해(항목·산식·대입·결과)가 산출물에 함께 실린다.",
      "en": "Two input modes are supported: direct input (user) and CAPM component input (ADR-0115). CAPM mode cites market values with source and as-of date (live, e.g. AlphaSpread, Bank of Korea ECOS), or derives them by formula when no value is available (Rf + β×ERP, credit-rating spread), with beta accompanied by a market-relative volatility estimate (regression R² and annualized volatility). Components are stored under wacc.* assumption keys, and the formula breakdown (item, formula, substitution, result) travels with the output.",
      "ja": "直接入力（user）とCAPM構成要素入力（ADR-0115）の2モードをサポートします。CAPMモードは市場で通用する数値（AlphaSpread、韓国銀行ECOSなど）を出典・基準日とともに引用（live）するか、引用値がなければ算式（Rf + β×ERP、信用格付けスプレッド）で導出し、ベータは市場対比の変動性推定（回帰R²・年率換算変動性）を伴います。構成要素は wacc.* の仮定キーで保存され、算式分解（項目・算式・代入・結果）が成果物に併記されます。"
    },
    "why_it_matters_ko": "직접 입력(user)과 CAPM 구성요소 입력(ADR-0115) 두 모드를 지원한다. CAPM 모드는 시장 통용 수치(AlphaSpread, 한국은행 ECOS 등)를 출처·기준일과 함께 인용(live)하거나, 인용값이 없으면 산식(Rf + β×ERP, 신용등급 가산금리)으로 유도하며 베타는 시장 대비 변동성 추정(회귀 R²·연율화 변동성)을 동반한다. 구성요소는 wacc.* 가정 키로 저장되고 산식 분해(항목·산식·대입·결과)가 산출물에 함께 실린다.",
    "category": "financial",
    "related": [
      "WACC Input Session",
      "WACC Confirmation",
      "Hurdle IRR",
      "Assumption Kind"
    ],
    "used_in": [
      "wacc-input-session"
    ],
    "owner": "valuation-agent"
  },
  {
    "key": "IRR",
    "ko": "내부수익률",
    "en": "Internal Rate of Return",
    "definition": {
      "ko": "투자안의 NPV를 0으로 만드는 할인율.",
      "en": "The discount rate that makes an investment's NPV equal to zero.",
      "ja": "投資案のNPVを0にする割引率です。"
    },
    "definition_ko": "투자안의 NPV를 0으로 만드는 할인율.",
    "why_it_matters": {
      "ko": "hurdle rate와 비교해 RAG 재무성 차원 판정의 핵심 지표이며, 히스테리시스 규칙(승격/강등 임계 분리)이 이 지표에 적용된다.",
      "en": "Compared with the hurdle rate, it is the core indicator for the RAG financial dimension judgement, and hysteresis rules (separate promotion and demotion thresholds) apply to it.",
      "ja": "ハードルレートと比較してRAG財務性次元の判定に使う中核指標であり、ヒステリシス規則（昇格・降格の閾値分離）がこの指標に適用されます。"
    },
    "why_it_matters_ko": "hurdle rate와 비교해 RAG 재무성 차원 판정의 핵심 지표이며, 히스테리시스 규칙(승격/강등 임계 분리)이 이 지표에 적용된다.",
    "category": "financial",
    "related": [
      "DSCR",
      "RAG",
      "Hurdle IRR"
    ],
    "used_in": [
      "investment-feasibility-modeling"
    ],
    "owner": "valuation-agent"
  },
  {
    "key": "DSCR",
    "ko": "원리금 상환 능력(DSCR)",
    "en": "Debt Service Coverage Ratio",
    "aliases": [
      "부채상환비율",
      "DSCR",
      "원리금 상환 능력",
      "원리금 상환 여력"
    ],
    "definition": {
      "ko": "영업현금흐름을 원리금 상환액(원금과 이자)으로 나눈 비율로, 1보다 클수록 갚을 여력이 있다는 뜻이다. 대출 약정 조건(커버넌트)의 기준 지표로 흔히 쓰인다. 화면에는 '원리금 상환 능력(DSCR)'으로 표기한다.",
      "en": "Operating cash flow divided by debt service (principal plus interest); a ratio above 1 means there is capacity to repay. It is commonly used as the benchmark metric for loan covenants. The screen labels it Debt Service Coverage Ratio (DSCR).",
      "ja": "営業キャッシュフローを元利金返済額（元本と利息）で割った比率で、1より大きければ返済余力があるという意味です。ローン契約条件（コベナンツ）の基準指標としてよく使われます。画面には「元利金返済能力（DSCR）」と表示します。"
    },
    "definition_ko": "영업현금흐름을 원리금 상환액(원금과 이자)으로 나눈 비율로, 1보다 클수록 갚을 여력이 있다는 뜻이다. 대출 약정 조건(커버넌트)의 기준 지표로 흔히 쓰인다. 화면에는 '원리금 상환 능력(DSCR)'으로 표기한다.",
    "why_it_matters": {
      "ko": "불황 시나리오에서 이 비율이 약정 기준을 밑돌면 기한이익상실로 이어져 유동성 위기가 된다 — 중단 기준(Kill Criteria) 후보다. 불황 시 값은 '불황 시 원리금 상환 능력' 항목에서 따로 본다.",
      "en": "If this ratio falls below the covenant threshold in a recession scenario, an event of default can follow and trigger a liquidity crisis — a Kill Criteria candidate. The downside value is viewed separately in the downside DSCR item.",
      "ja": "不況シナリオでこの比率が契約基準を下回ると期限の利益喪失につながり、流動性危機になります。中止基準（Kill Criteria）の候補です。不況時の値は「不況時の元利金返済能力」項目で別途確認します。"
    },
    "why_it_matters_ko": "불황 시나리오에서 이 비율이 약정 기준을 밑돌면 기한이익상실로 이어져 유동성 위기가 된다 — 중단 기준(Kill Criteria) 후보다. 불황 시 값은 '불황 시 원리금 상환 능력' 항목에서 따로 본다.",
    "category": "financial",
    "related": [
      "Covenant",
      "Downside DSCR",
      "Kill Criteria"
    ],
    "used_in": [
      "debt-and-contingent-liability-simulation"
    ],
    "owner": "valuation-agent",
    "aliases_localized": {
      "en": [
        "Debt service coverage ratio",
        "DSCR",
        "Ability to repay principal and interest",
        "Capacity to repay principal and interest"
      ],
      "ja": [
        "債務返済比率",
        "DSCR",
        "元利金返済能力",
        "元利金返済余力"
      ]
    }
  },
  {
    "key": "QoE",
    "ko": "수익의 질",
    "en": "Quality of Earnings",
    "definition": {
      "ko": "일회성·비경상 항목을 제거하고 정상화한 EBITDA 분석. 브라운필드(M&A) 전용 절차.",
      "en": "An analysis of normalized EBITDA that removes one-off and non-recurring items. A Brown Field (M&A) dedicated procedure.",
      "ja": "一時的・非経常的な項目を除いて正常化したEBITDAの分析です。ブラウンフィールド（M&A）専用の手続きです。"
    },
    "definition_ko": "일회성·비경상 항목을 제거하고 정상화한 EBITDA 분석. 브라운필드(M&A) 전용 절차.",
    "why_it_matters": {
      "ko": "정상화 EBITDA가 밸류에이션 브리지의 출발점이 되며, 여기서 나온 조정 항목이 dd_finding.value_impact로 모델에 직결된다.",
      "en": "Normalized EBITDA is the starting point of the valuation bridge, and adjustments from QoE flow directly into the model as dd_finding.value_impact.",
      "ja": "正常化EBITDAはバリュエーション・ブリッジの出発点となり、ここから出る調整項目が dd_finding.value_impact としてモデルに直結します。"
    },
    "why_it_matters_ko": "정상화 EBITDA가 밸류에이션 브리지의 출발점이 되며, 여기서 나온 조정 항목이 dd_finding.value_impact로 모델에 직결된다.",
    "category": "financial",
    "related": [
      "DD Finding",
      "Valuation Bridge"
    ],
    "used_in": [
      "quality-of-earnings"
    ],
    "owner": "financial-analyst"
  },
  {
    "key": "Assumption Kind",
    "ko": "가정 종류",
    "en": "Assumption Kind",
    "definition": {
      "ko": "가정 레지스트리의 값 유형 — live(자동 수집), user(사용자 입력), derived(계산 도출), assumed(추정).",
      "en": "The value type in the assumption registry: live (automatically collected), user (user input), derived (computed), assumed (estimated).",
      "ja": "仮定レジストリの値の種類です。live（自動収集）、user（利用者入力）、derived（計算導出）、assumed（推定）。"
    },
    "definition_ko": "가정 레지스트리의 값 유형 — live(자동 수집), user(사용자 입력), derived(계산 도출), assumed(추정).",
    "why_it_matters": {
      "ko": "assumed는 rationale이 NOT NULL 제약이라 근거 없는 숫자가 보고서에 들어가는 것을 스키마 레벨에서 막는다.",
      "en": "Assumed values have a NOT NULL constraint on rationale, blocking unsupported numbers from entering reports at the schema level.",
      "ja": "assumed は rationale が NOT NULL 制約なので、根拠のない数字が報告書に入るのをスキーマレベルで防ぎます。"
    },
    "why_it_matters_ko": "assumed는 rationale이 NOT NULL 제약이라 근거 없는 숫자가 보고서에 들어가는 것을 스키마 레벨에서 막는다.",
    "category": "financial",
    "related": [
      "WACC"
    ],
    "used_in": [
      "investment-feasibility-modeling",
      "assumption-audit"
    ],
    "owner": "valuation-agent"
  },
  {
    "key": "Anchor Ref",
    "ko": "기준값 참조(앵커)",
    "en": "Anchor Reference",
    "aliases": [
      "앵커 참조"
    ],
    "definition": {
      "ko": "예측값(projection)이 근거하는 과거 데이터나 피어 데이터를 가리키는 참조 필드.",
      "en": "A reference field pointing to the historical or peer data on which a projection rests.",
      "ja": "予測値（projection）が根拠とする過去データやピアデータを指す参照フィールドです。"
    },
    "definition_ko": "예측값(projection)이 근거하는 과거 데이터나 피어 데이터를 가리키는 참조 필드.",
    "why_it_matters": {
      "ko": "“매출총이익률 22%”가 어디서 왔는지(“피어 5개사 5년 중앙값”) 추적 가능하게 만드는 핵심 필드다.",
      "en": "It is the key field that makes a claim such as gross margin 22% traceable to where it came from (the five-year median of five peer companies).",
      "ja": "「売上総利益率22%」がどこから来たか（「ピア5社の5年中央値」）を追跡可能にする中核フィールドです。"
    },
    "why_it_matters_ko": "“매출총이익률 22%”가 어디서 왔는지(“피어 5개사 5년 중앙값”) 추적 가능하게 만드는 핵심 필드다.",
    "category": "financial",
    "related": [
      "Peer Group",
      "Base Rate"
    ],
    "used_in": [
      "growth-projection-modeling"
    ],
    "owner": "financial-analyst",
    "aliases_localized": {
      "en": [
        "Anchor reference"
      ],
      "ja": [
        "アンカー参照"
      ]
    }
  },
  {
    "key": "Base Rate",
    "ko": "기준 비율",
    "en": "Base Rate",
    "aliases": [
      "기저율",
      "기준율",
      "base_rate"
    ],
    "definition": {
      "ko": "과거·피어 사례의 실제 분포(하위 10%·중앙값·상위 10%)에 근거한 참조값. 값마다 출처, 확인한 날짜, 관리자, 근거 종류(내부 사후 평가·공개 연구·규제 통계·산업 데이터)를 반드시 함께 적어 두는 base_rate 표에서 가져온다(ADR-0187 D2). 출처 없는 행은 시스템이 받지 않는다.",
      "en": "A reference value based on the actual distribution of historical and peer cases (bottom 10%, median, top 10%). It comes from the base_rate table, where every value must record its source, date checked, manager, and evidence type (internal post-evaluation, public research, regulatory statistics, industry data) (ADR-0187 D2). The system rejects rows without a source.",
      "ja": "過去・ピア事例の実際の分布（下位10%・中央値・上位10%）に基づく参照値です。値ごとに出典、確認日、管理者、根拠の種類（社内事後評価・公開研究・規制統計・産業データ）を必ず併記する base_rate 表から取得します（ADR-0187 D2）。出典のない行はシステムが受け付けません。"
    },
    "definition_ko": "과거·피어 사례의 실제 분포(하위 10%·중앙값·상위 10%)에 근거한 참조값. 값마다 출처, 확인한 날짜, 관리자, 근거 종류(내부 사후 평가·공개 연구·규제 통계·산업 데이터)를 반드시 함께 적어 두는 base_rate 표에서 가져온다(ADR-0187 D2). 출처 없는 행은 시스템이 받지 않는다.",
    "why_it_matters": {
      "ko": "예측 성장률이 과거·피어 분포 상위 10% 밖이면 자동 경고가 발동한다. 근거 없는 하키스틱 예측을 구조적으로 막는 장치다. 저장된 행이 없으면 기본값을 채우지 않고 '없음(not_available)'으로 답한다. 2026-10-28에 공개 연구 기반 첫 제안 파일(23행)이 만들어졌지만 담당자가 가져오기를 실행해야 데이터베이스에 들어간다. 값 이름이 _mean이면 평균, share_로 시작하면 비율이며 중앙값이 아니다.",
      "en": "When a projected growth rate falls outside the top decile of the historical/peer distribution, an automatic warning fires. It structurally blocks unsupported hockey-stick forecasts. If no stored row exists, the system does not fill a default but answers not_available. The first public-research-based proposal file (23 rows) was created on 2026-10-28, but an owner must run the import to put it in the database. If a value name ends with _mean it is an average, and if it starts with share_ it is a ratio, not a median.",
      "ja": "予測成長率が過去・ピア分布の上位10%を外れると自動警告が発動します。根拠のないホッケースティック予測を構造的に防ぐ仕組みです。保存された行がなければ既定値で埋めず、not_available と答えます。2026-10-28に公開研究に基づく最初の提案ファイル（23行）が作られましたが、担当者が取り込みを実行しなければデータベースには入りません。値の名前が _mean なら平均、share_ で始まれば比率であり、中央値ではありません。"
    },
    "why_it_matters_ko": "예측 성장률이 과거·피어 분포 상위 10% 밖이면 자동 경고가 발동한다. 근거 없는 하키스틱 예측을 구조적으로 막는 장치다. 저장된 행이 없으면 기본값을 채우지 않고 '없음(not_available)'으로 답한다. 2026-10-28에 공개 연구 기반 첫 제안 파일(23행)이 만들어졌지만 담당자가 가져오기를 실행해야 데이터베이스에 들어간다. 값 이름이 _mean이면 평균, share_로 시작하면 비율이며 중앙값이 아니다.",
    "category": "financial",
    "source": "ADR-0187 D2; docs/architecture/base-rate-import-format.md",
    "related": [
      "Anchor Ref",
      "Reference Class Forecasting"
    ],
    "used_in": [
      "assumption-audit",
      "growth-projection-modeling"
    ],
    "owner": "risk-officer",
    "aliases_localized": {
      "en": [
        "Base rate",
        "Benchmark rate",
        "base_rate"
      ],
      "ja": [
        "ベースレート",
        "基準率",
        "base_rate"
      ]
    }
  },
  {
    "key": "Peer Group",
    "ko": "비교 기업군",
    "en": "Peer Group",
    "aliases": [
      "피어 그룹",
      "피어",
      "비교 기업 집단"
    ],
    "definition": {
      "ko": "재무 벤치마크 비교 대상이 되는 유사 기업 집단.",
      "en": "A group of similar companies used as the comparison set for financial benchmarking.",
      "ja": "財務ベンチマーク比較の対象となる類似企業の集団です。"
    },
    "definition_ko": "재무 벤치마크 비교 대상이 되는 유사 기업 집단.",
    "why_it_matters": {
      "ko": "선정 근거를 필수 기록해야 한다 — 자의적 피어 선정은 벤치마크 자체를 무력화한다. 신규 사업은 과거 실적이 없으므로 피어의 과거가 유일한 앵커다.",
      "en": "The basis for selection must be recorded; arbitrary peer selection undermines the benchmark itself. A new business has no history, so the peers' history is the only anchor.",
      "ja": "選定根拠を必ず記録する必要があります。恣意的なピア選定はベンチマーク自体を無力化します。新規事業は過去実績がないため、ピアの過去が唯一のアンカーです。"
    },
    "why_it_matters_ko": "선정 근거를 필수 기록해야 한다 — 자의적 피어 선정은 벤치마크 자체를 무력화한다. 신규 사업은 과거 실적이 없으므로 피어의 과거가 유일한 앵커다.",
    "category": "financial",
    "related": [
      "Anchor Ref"
    ],
    "used_in": [
      "peer-benchmarking"
    ],
    "owner": "financial-analyst",
    "aliases_localized": {
      "en": [
        "Peer group",
        "Peer",
        "Comparable company group"
      ],
      "ja": [
        "ピアグループ",
        "ピア",
        "比較企業集団"
      ]
    }
  },
  {
    "key": "ROIC Driver Tree",
    "ko": "ROIC 요인 분해도",
    "en": "ROIC Value Driver Tree",
    "aliases": [
      "ROIC 밸류 드라이버 트리",
      "밸류 드라이버 트리",
      "가치 동인 분해도"
    ],
    "definition": {
      "ko": "투하자본이익률(ROIC)을 5단계로 분해한 재무 분석 구조. co-consult에서 이식된 기존 파이프라인.",
      "en": "A financial analysis structure decomposing return on invested capital (ROIC) into five levels. An existing pipeline ported from co-consult.",
      "ja": "投下資本利益率（ROIC）を5段階に分解した財務分析構造です。co-consult から移植した既存パイプラインです。"
    },
    "definition_ko": "투하자본이익률(ROIC)을 5단계로 분해한 재무 분석 구조. co-consult에서 이식된 기존 파이프라인.",
    "why_it_matters": {
      "ko": "과거 재무 분석의 기반이며, 이 위에 피어 벤치마크·성장성 예측 공백을 채워 넣는 구조다.",
      "en": "It is the basis of historical financial analysis, on top of which peer benchmarking and growth-forecast gaps are filled in.",
      "ja": "過去財務分析の基盤であり、その上にピアベンチマークや成長性予測の空白を埋め込む構造です。"
    },
    "why_it_matters_ko": "과거 재무 분석의 기반이며, 이 위에 피어 벤치마크·성장성 예측 공백을 채워 넣는 구조다.",
    "category": "financial",
    "related": [
      "Peer Group"
    ],
    "used_in": [
      "historical-financial-analysis"
    ],
    "owner": "financial-analyst",
    "aliases_localized": {
      "en": [
        "ROIC value driver tree",
        "Value driver tree",
        "Value driver breakdown"
      ],
      "ja": [
        "ROICバリュードライバーツリー",
        "バリュードライバーツリー",
        "価値ドライバー分解図"
      ]
    }
  },
  {
    "key": "Covenant",
    "ko": "대출 약정 조건(커버넌트)",
    "en": "Covenant",
    "aliases": [
      "재무약정",
      "커버넌트",
      "약정 조건",
      "재무 약정"
    ],
    "definition": {
      "ko": "대출 계약에 담긴 재무 조건으로, 지키지 못하면 대출 기관이 조기 상환을 요구할 수 있다(예 — 원리금 상환 능력(DSCR)을 일정 수준 이상 유지). 화면에는 '대출 약정 조건(커버넌트)'으로 표기한다.",
      "en": "A financial condition in a loan agreement that, if breached, lets the lender demand early repayment (for example, maintaining DSCR above a certain level). The screen labels it Covenant.",
      "ja": "ローン契約に含まれる財務条件で、守れなければ貸し手が期限前返済を求められます（例：元利金返済能力（DSCR）を一定水準以上に維持）。画面には「ローン契約条件（コベナンツ）」と表示します。"
    },
    "definition_ko": "대출 계약에 담긴 재무 조건으로, 지키지 못하면 대출 기관이 조기 상환을 요구할 수 있다(예 — 원리금 상환 능력(DSCR)을 일정 수준 이상 유지). 화면에는 '대출 약정 조건(커버넌트)'으로 표기한다.",
    "why_it_matters": {
      "ko": "경영권 변경(CoC) 조항에 의한 기한이익상실이 M&A에서 가장 위험한 조항 중 하나다 — 클로징 시 상환 소요로 계상해야 한다.",
      "en": "An event of default under a change-of-control clause is one of the most dangerous clauses in M&A and must be counted as a repayment need at closing.",
      "ja": "経営権変更（CoC）条項による期限の利益喪失はM&Aで最も危険な条項の1つであり、クロージング時の返済所要額として計上する必要があります。"
    },
    "why_it_matters_ko": "경영권 변경(CoC) 조항에 의한 기한이익상실이 M&A에서 가장 위험한 조항 중 하나다 — 클로징 시 상환 소요로 계상해야 한다.",
    "category": "financial",
    "related": [
      "DSCR",
      "Downside DSCR",
      "Change of Control"
    ],
    "used_in": [
      "debt-and-contingent-liability-simulation"
    ],
    "owner": "valuation-agent",
    "aliases_localized": {
      "en": [
        "Financial covenant",
        "Covenant",
        "Covenant terms",
        "Financial covenant"
      ],
      "ja": [
        "財務コベナンツ",
        "コベナンツ",
        "契約条件",
        "財務コベナンツ"
      ]
    }
  },
  {
    "key": "Golden Parachute",
    "ko": "경영권 변경 시 경영진 보상(골든 파라슈트)",
    "en": "Golden Parachute",
    "aliases": [
      "경영진 CoC 트리거 보상",
      "골든 파라슈트"
    ],
    "definition": {
      "ko": "경영권 변경(CoC) 시 경영진에게 즉시 지급되는 보상.",
      "en": "Compensation paid immediately to executives upon a change of control (CoC).",
      "ja": "経営権変更（CoC）時に経営陣に即時支払われる報酬です。"
    },
    "definition_ko": "경영권 변경(CoC) 시 경영진에게 즉시 지급되는 보상.",
    "why_it_matters": {
      "ko": "딜 클로징과 동시에 나가는 현금인데 밸류에이션에서 자주 누락되는 항목이다.",
      "en": "It is cash leaving at the same time as deal closing, yet is often omitted from valuation.",
      "ja": "ディールのクロージングと同時に出ていく現金でありながら、バリュエーションで見落とされがちな項目です。"
    },
    "why_it_matters_ko": "딜 클로징과 동시에 나가는 현금인데 밸류에이션에서 자주 누락되는 항목이다.",
    "category": "financial",
    "related": [
      "Change of Control"
    ],
    "used_in": [
      "management-incentive-review"
    ],
    "owner": "hr-integration-agent",
    "aliases_localized": {
      "en": [
        "Executive CoC-triggered compensation",
        "Golden parachute"
      ],
      "ja": [
        "経営陣のCoCトリガー報酬",
        "ゴールデンパラシュート"
      ]
    }
  },
  {
    "key": "Revenue Quality",
    "ko": "매출의 질",
    "en": "Revenue Quality",
    "definition": {
      "ko": "같은 매출액이라도 얼마나 믿고 이어갈 수 있는지를 따지는 평가. 최소 네 개 축 — 집중도, 이익률, 회수 기간, 반복성 — 을 상위 고객·세그먼트별로 겹쳐 본다.",
      "en": "An assessment of how much a given revenue can be trusted and sustained, viewing at least four axes — concentration, margin, collection period, and recurrence — across top customers and segments.",
      "ja": "同じ売上高でも、どれだけ信頼して継続できるかを問う評価です。集中度・利益率・回収期間・反復性の少なくとも4軸を、主要顧客・セグメント別に重ねて見ます。"
    },
    "definition_ko": "같은 매출액이라도 얼마나 믿고 이어갈 수 있는지를 따지는 평가. 최소 네 개 축 — 집중도, 이익률, 회수 기간, 반복성 — 을 상위 고객·세그먼트별로 겹쳐 본다.",
    "why_it_matters": {
      "ko": "매출 규모만으로는 밸류에이션의 바탕이 되는 매출을 믿을 수 없다. 한 축만 보면 놓치는 위험(최대 고객이 가장 늦게 지급하고 마진도 가장 낮은 경우 등)을 교차해 잡아내며, 축별 판정은 합산 점수 없이 따로 보인다. 상업 DD의 권고 항목 cdd-08이다.",
      "en": "Revenue size alone does not make the revenue underlying a valuation trustworthy. Cross-checking axes catches risks a single axis misses (for example, the largest customer paying latest and having the lowest margin), and each axis is shown separately with no combined score. It is recommended item cdd-08 of commercial DD.",
      "ja": "売上規模だけではバリュエーションの土台となる売上を信頼できません。1軸だけを見ると見落とすリスク（最大顧客が最も支払いが遅く利益率も最も低い場合など）を相互に捉え、軸別の判定は合算点なしに個別に示します。商業DDの推奨項目 cdd-08 です。"
    },
    "why_it_matters_ko": "매출 규모만으로는 밸류에이션의 바탕이 되는 매출을 믿을 수 없다. 한 축만 보면 놓치는 위험(최대 고객이 가장 늦게 지급하고 마진도 가장 낮은 경우 등)을 교차해 잡아내며, 축별 판정은 합산 점수 없이 따로 보인다. 상업 DD의 권고 항목 cdd-08이다.",
    "category": "financial",
    "related": [
      "QoE",
      "DSO"
    ],
    "used_in": [
      "commercial-due-diligence"
    ],
    "owner": "commercial-dd-agent"
  },
  {
    "key": "DSO",
    "ko": "매출채권 회수 기간",
    "en": "Days Sales Outstanding",
    "definition": {
      "ko": "매출이 발생한 뒤 대금을 회수하기까지 걸리는 평균 일수(매출채권 ÷ 매출 × 기간 일수).",
      "en": "The average number of days from revenue recognition to collection (accounts receivable ÷ revenue × days in period).",
      "ja": "売上が発生してから代金を回収するまでの平均日数です（売掛金 ÷ 売上 × 期間日数）。"
    },
    "definition_ko": "매출이 발생한 뒤 대금을 회수하기까지 걸리는 평균 일수(매출채권 ÷ 매출 × 기간 일수).",
    "why_it_matters": {
      "ko": "전사 평균만 보면 특정 대형 고객의 지급 지연이 가려진다. 고객별 연령분석으로 봐야 운전자본 가정과 매출의 질(회수 기간 축)에 정확히 반영된다.",
      "en": "A company-wide average hides payment delays from a specific large customer. Customer-level aging analysis is needed so working-capital assumptions and the collection-period axis of revenue quality reflect them accurately.",
      "ja": "全社平均だけでは特定の大口顧客の支払い遅延が隠れます。顧客別の年齢分析で見なければ、運転資本の仮定や売上の質（回収期間軸）に正確に反映されません。"
    },
    "why_it_matters_ko": "전사 평균만 보면 특정 대형 고객의 지급 지연이 가려진다. 고객별 연령분석으로 봐야 운전자본 가정과 매출의 질(회수 기간 축)에 정확히 반영된다.",
    "category": "financial",
    "related": [
      "Revenue Quality",
      "QoE"
    ],
    "used_in": [
      "commercial-due-diligence",
      "quality-of-earnings"
    ],
    "owner": "financial-analyst"
  },
  {
    "key": "Hurdle IRR",
    "ko": "최소 요구 수익률(허들 IRR)",
    "en": "Hurdle IRR",
    "aliases": [
      "허들 IRR",
      "허들 수익률",
      "허들레이트",
      "hurdle_irr",
      "hurdle rate"
    ],
    "definition": {
      "ko": "투자안이 통과하려면 내부수익률(IRR)이 넘어야 하는 최소 기준 수익률. 사람이 WACC 입력 세션에서 WACC와 함께 확정한다. 비율로 입력하며 12%는 0.12이다(0과 1 사이만 받는다).",
      "en": "The minimum benchmark return an investment's IRR must exceed to pass. A person confirms it together with WACC in the WACC input session. Entered as a ratio where 12% is 0.12 (only values between 0 and 1 are accepted).",
      "ja": "投資案が通るために内部収益率（IRR）が超えなければならない最低基準収益率です。人がWACC入力セッションでWACCとともに確定します。比率で入力し、12%は0.12です（0と1の間のみ受け付けます）。"
    },
    "definition_ko": "투자안이 통과하려면 내부수익률(IRR)이 넘어야 하는 최소 기준 수익률. 사람이 WACC 입력 세션에서 WACC와 함께 확정한다. 비율로 입력하며 12%는 0.12이다(0과 1 사이만 받는다).",
    "why_it_matters": {
      "ko": "확정 전 기본값(0.10)으로 계산한 값은 '잠정 할인율' 표시를 달고 나온다. 확정되지 않으면 사업성(FS) GO를 기록할 수 없고, 브라운필드 '기준 시나리오에서 허들을 넘는 대상이 없음' 중단 기준도 평가하지 못한 상태로 남는다. WACC가 허들 IRR 이상이면 두 비율을 다시 확인하라는 경고가 뜬다.",
      "en": "Values calculated with the pre-confirmation default (0.10) carry a provisional discount rate marker. Without confirmation, an FS GO cannot be recorded, and the Brown Field kill criterion of no target clearing the hurdle in the base scenario cannot be evaluated either. If WACC is at or above the hurdle IRR, a warning asks to recheck both rates.",
      "ja": "確定前の既定値（0.10）で計算した値には「暫定割引率」の表示が付きます。確定しなければ事業性（FS）GOを記録できず、ブラウンフィールドの「基準シナリオでハードルを超える対象がない」中止基準も評価できない状態のまま残ります。WACCがハードルIRR以上なら、2つの比率を再確認するよう警告が出ます。"
    },
    "why_it_matters_ko": "확정 전 기본값(0.10)으로 계산한 값은 '잠정 할인율' 표시를 달고 나온다. 확정되지 않으면 사업성(FS) GO를 기록할 수 없고, 브라운필드 '기준 시나리오에서 허들을 넘는 대상이 없음' 중단 기준도 평가하지 못한 상태로 남는다. WACC가 허들 IRR 이상이면 두 비율을 다시 확인하라는 경고가 뜬다.",
    "category": "financial",
    "source": "ADR-0186 D8; db/lib/wacc-confirmation.ts",
    "related": [
      "IRR",
      "WACC",
      "WACC Confirmation"
    ],
    "used_in": [
      "wacc-input-session",
      "investment-feasibility-modeling"
    ],
    "owner": "valuation-agent",
    "aliases_localized": {
      "en": [
        "Hurdle IRR",
        "Hurdle return",
        "Hurdle rate",
        "hurdle_irr",
        "hurdle rate"
      ],
      "ja": [
        "ハードルIRR",
        "ハードル収益率",
        "ハードルレート",
        "hurdle_irr",
        "ハードルレート"
      ]
    }
  },
  {
    "key": "WACC Confirmation",
    "ko": "할인율 확정(WACC 확인)",
    "en": "WACC Confirmation",
    "aliases": [
      "WACC 확인",
      "할인율 확정",
      "할인율 확정됨",
      "잠정 할인율",
      "provisional discount rate",
      "wacc_confirmed"
    ],
    "definition": {
      "ko": "사람이 WACC 입력 세션에서 WACC 적용 주체, WACC, 허들 IRR 세 가지를 모두 직접 입력해 확정한 상태. 선정 대상의 자체 세션이 있으면 그 세션, 없으면 프로젝트 세션을 보며, 가장 최근 기록이 판정한다. 확정 전에는 할인율에 따라 달라지는 모든 값에 '잠정 할인율' 표시가 붙는다.",
      "en": "The state in which a person has directly entered and confirmed all three of the WACC approver, WACC, and hurdle IRR in the WACC input session. If the selected target has its own session it is used; otherwise the project session is used, and the most recent record decides. Before confirmation, every value depending on the discount rate carries a provisional discount rate marker.",
      "ja": "人がWACC入力セッションで、WACC適用主体、WACC、ハードルIRRの3つすべてを直接入力して確定した状態です。選定対象に自らのセッションがあればそのセッション、なければプロジェクトのセッションを見て、最も新しい記録が判定します。確定前は割引率に依存するすべての値に「暫定割引率」の表示が付きます。"
    },
    "definition_ko": "사람이 WACC 입력 세션에서 WACC 적용 주체, WACC, 허들 IRR 세 가지를 모두 직접 입력해 확정한 상태. 선정 대상의 자체 세션이 있으면 그 세션, 없으면 프로젝트 세션을 보며, 가장 최근 기록이 판정한다. 확정 전에는 할인율에 따라 달라지는 모든 값에 '잠정 할인율' 표시가 붙는다.",
    "why_it_matters": {
      "ko": "확정 전에는 사업성(FS) GO를 기록할 수 없고(면제 경로 없음, 409 wacc_unconfirmed) S8도 끝낼 수 없다. 이후 게이트는 확정이 해제된 경우에만 막는다. HOLD와 KILL은 언제든 기록할 수 있다.",
      "en": "Before confirmation, an FS GO cannot be recorded (no waiver path, 409 wacc_unconfirmed) and S8 cannot be completed. Later gates block only if confirmation has been lifted. HOLD and KILL can always be recorded.",
      "ja": "確定前は事業性（FS）GOを記録できず（免除経路なし、409 wacc_unconfirmed）、S8も終えられません。以降のゲートは確定が解除された場合にのみ妨げます。HOLDとKILLはいつでも記録できます。"
    },
    "why_it_matters_ko": "확정 전에는 사업성(FS) GO를 기록할 수 없고(면제 경로 없음, 409 wacc_unconfirmed) S8도 끝낼 수 없다. 이후 게이트는 확정이 해제된 경우에만 막는다. HOLD와 KILL은 언제든 기록할 수 있다.",
    "category": "financial",
    "source": "ADR-0186 D8; neb-policy 2.2; checklist bf-02",
    "related": [
      "WACC",
      "Hurdle IRR",
      "Gate Snapshot Acknowledgement"
    ],
    "used_in": [
      "wacc-input-session",
      "stage-gate-governance"
    ],
    "owner": "quant-methodologist",
    "aliases_localized": {
      "en": [
        "WACC confirmation",
        "Discount rate finalization",
        "Discount rate finalized",
        "Provisional discount rate",
        "provisional discount rate",
        "wacc_confirmed"
      ],
      "ja": [
        "WACC確認",
        "割引率確定",
        "割引率確定済み",
        "暫定割引率",
        "暫定割引率",
        "wacc_confirmed"
      ]
    }
  },
  {
    "key": "Downside DSCR",
    "ko": "불황 시 원리금 상환 능력(하방 DSCR)",
    "en": "Downside DSCR",
    "aliases": [
      "하방 DSCR",
      "다운사이드 DSCR",
      "downside DSCR",
      "하방 상환 능력"
    ],
    "definition": {
      "ko": "채택한 S8 케이스의 불황(다운사이드) 현금흐름에 등록된 차입 조건(만기·상환 방식·금리)을 적용해 계산한 기간별 원리금 상환 능력(DSCR) 중 가장 낮은 값. 불황 케이스가 없으면 기준 케이스로 계산하고 그 사실을 안내한다. 한 함수가 S10 확인, 약정 조건 여유 화면, 투자심의 자료, 위험 히트맵, RAG 변수를 모두 같은 값으로 채운다.",
      "en": "The lowest DSCR across periods, computed by applying the registered borrowing terms (maturity, repayment method, interest rate) to the downside cash flows of the adopted S8 case. If there is no downside case, it is computed from the base case and this fact is shown. One function fills the S10 confirmation, covenant headroom screen, IC package, risk heatmap, and RAG variables with the same value.",
      "ja": "採用したS8ケースの不況（ダウンサイド）キャッシュフローに、登録された借入条件（満期・返済方式・金利）を適用して計算した期間別の元利金返済能力（DSCR）のうち最も低い値です。不況ケースがなければ基準ケースで計算し、その事実を案内します。1つの関数がS10確認、契約条件余裕画面、投資委員会資料、リスクヒートマップ、RAG変数をすべて同じ値で埋めます。"
    },
    "definition_ko": "채택한 S8 케이스의 불황(다운사이드) 현금흐름에 등록된 차입 조건(만기·상환 방식·금리)을 적용해 계산한 기간별 원리금 상환 능력(DSCR) 중 가장 낮은 값. 불황 케이스가 없으면 기준 케이스로 계산하고 그 사실을 안내한다. 한 함수가 S10 확인, 약정 조건 여유 화면, 투자심의 자료, 위험 히트맵, RAG 변수를 모두 같은 값으로 채운다.",
    "why_it_matters": {
      "ko": "S10은 이 값이 1.3배 미만이거나, 선언한 DSCR 약정 조건을 위반했거나, 필요한 차입 조건이 빠져 있으면(빠진 항목을 이름으로 알려 준다) 막힌다. 1.3배는 RAG 초록 조건과 맞춘 값으로 2026-10-29에 소유자가 1.2배에서 올렸다. 입력이 없으면 추정하지 않고 '근거 부족'으로 답한다. 순레버리지 같은 다른 약정은 재무상태표 입력이 없어 검증하지 않은 항목으로 나열한다.",
      "en": "S10 blocks if this value is below 1.3x, if a declared DSCR covenant is breached, or if required borrowing terms are missing (the missing items are named). The 1.3x threshold aligns with the RAG Green condition and was raised from 1.2x by the owner on 2026-10-29. Without input it answers insufficient basis rather than estimating. Other covenants such as net leverage are listed as unverified items because balance sheet inputs are absent.",
      "ja": "S10はこの値が1.3倍未満の場合、宣言したDSCR契約条件に違反した場合、必要な借入条件が欠けている場合（欠けた項目を名前で示します）に止まります。1.3倍はRAG緑条件に合わせた値で、2026-10-29にオーナーが1.2倍から引き上げました。入力がなければ推定せず「根拠不足」と答えます。純レバレッジなどの他の契約条件は、貸借対照表入力がないため未検証項目として列挙します。"
    },
    "why_it_matters_ko": "S10은 이 값이 1.3배 미만이거나, 선언한 DSCR 약정 조건을 위반했거나, 필요한 차입 조건이 빠져 있으면(빠진 항목을 이름으로 알려 준다) 막힌다. 1.3배는 RAG 초록 조건과 맞춘 값으로 2026-10-29에 소유자가 1.2배에서 올렸다. 입력이 없으면 추정하지 않고 '근거 부족'으로 답한다. 순레버리지 같은 다른 약정은 재무상태표 입력이 없어 검증하지 않은 항목으로 나열한다.",
    "category": "financial",
    "source": "app/web-next/lib/covenant-dscr.ts (S10_MIN_DOWNSIDE_DSCR = 1.3); ADR-0187 D2",
    "related": [
      "DSCR",
      "Covenant",
      "Kill Criteria"
    ],
    "used_in": [
      "debt-and-contingent-liability-simulation",
      "financing-plan-review"
    ],
    "owner": "valuation-agent",
    "aliases_localized": {
      "en": [
        "Downside DSCR",
        "Downside DSCR",
        "downside DSCR",
        "Downside repayment capacity"
      ],
      "ja": [
        "下方DSCR",
        "ダウンサイドDSCR",
        "ダウンサイドDSCR",
        "下方時の返済能力"
      ]
    }
  },
  {
    "key": "CGT",
    "ko": "표준화물선환산톤수",
    "en": "Compensated Gross Tonnage",
    "definition": {
      "ko": "선박의 건조 난이도를 반영해 총톤수(GT)를 보정한 조선업 표준 생산량 단위.",
      "en": "The shipbuilding industry's standard output unit, adjusting gross tonnage (GT) to reflect the difficulty of building a vessel.",
      "ja": "船舶の建造難易度を反映して総トン数（GT）を補正した、造船業の標準生産量単位です。"
    },
    "definition_ko": "선박의 건조 난이도를 반영해 총톤수(GT)를 보정한 조선업 표준 생산량 단위.",
    "why_it_matters": {
      "ko": "선박 시장 규모를 척수나 GT가 아닌 CGT로 봐야 건조 물량을 실질적으로 비교할 수 있다. 프록시 체인의 최상위 단위다.",
      "en": "Ship market size must be viewed in CGT, not vessel count or GT, to compare building volumes meaningfully. It is the top-level unit of the proxy chain.",
      "ja": "船舶市場規模を隻数やGTではなくCGTで見なければ、建造量を実質的に比較できません。プロキシチェーンの最上位単位です。"
    },
    "why_it_matters_ko": "선박 시장 규모를 척수나 GT가 아닌 CGT로 봐야 건조 물량을 실질적으로 비교할 수 있다. 프록시 체인의 최상위 단위다.",
    "category": "unit",
    "aliases": [
      "보정총톤수"
    ],
    "related": [
      "GT",
      "DWT",
      "BHP"
    ],
    "used_in": [
      "proxy-industry-chain",
      "unit-conversion-calibration"
    ],
    "source": "OECD 조선작업부회(WP6)",
    "owner": "quant-methodologist",
    "aliases_localized": {
      "en": [
        "Compensated gross tonnage"
      ],
      "ja": [
        "標準貨物船換算トン数"
      ]
    }
  },
  {
    "key": "GT",
    "ko": "총톤수",
    "en": "Gross Tonnage",
    "definition": {
      "ko": "선박 내부 전체 용적을 기준으로 산출한 톤수. 건조 난이도는 반영하지 않는다.",
      "en": "Tonnage calculated from the total internal volume of a vessel. It does not reflect building difficulty.",
      "ja": "船舶内部の全体積を基準に算出したトン数です。建造難易度は反映しません。"
    },
    "definition_ko": "선박 내부 전체 용적을 기준으로 산출한 톤수. 건조 난이도는 반영하지 않는다.",
    "why_it_matters": {
      "ko": "CGT와 혼동하기 쉽다 — GT만으로는 선박 시장 규모를 비교할 때 건조 난이도 차이를 놓친다.",
      "en": "It is easily confused with CGT: GT alone misses differences in building difficulty when comparing ship market size.",
      "ja": "CGTと混同しやすい指標です。GTだけでは船舶市場規模を比較する際に建造難易度の差を見落とします。"
    },
    "why_it_matters_ko": "CGT와 혼동하기 쉽다 — GT만으로는 선박 시장 규모를 비교할 때 건조 난이도 차이를 놓친다.",
    "category": "unit",
    "related": [
      "CGT",
      "DWT"
    ],
    "used_in": [
      "unit-conversion-calibration"
    ],
    "owner": "quant-methodologist"
  },
  {
    "key": "DWT",
    "ko": "재화중량톤수",
    "en": "Deadweight Tonnage",
    "definition": {
      "ko": "선박이 실을 수 있는 화물·연료·승무원 등의 총 중량.",
      "en": "The total weight of cargo, fuel, crew, and other items a vessel can carry.",
      "ja": "船舶が積載できる貨物・燃料・乗員などの総重量です。"
    },
    "definition_ko": "선박이 실을 수 있는 화물·연료·승무원 등의 총 중량.",
    "why_it_matters": {
      "ko": "화물선 시장 규모를 표현할 때 흔히 쓰이는 단위지만, CGT와 목적이 다르므로 프록시 체인에서 섞어 쓰면 안 된다.",
      "en": "It is commonly used to express cargo ship market size, but its purpose differs from CGT, so the two must not be mixed in a proxy chain.",
      "ja": "貨物船の市場規模を表すときによく使われる単位ですが、CGTとは目的が異なるため、プロキシチェーンで混用してはいけません。"
    },
    "why_it_matters_ko": "화물선 시장 규모를 표현할 때 흔히 쓰이는 단위지만, CGT와 목적이 다르므로 프록시 체인에서 섞어 쓰면 안 된다.",
    "category": "unit",
    "related": [
      "CGT",
      "GT"
    ],
    "used_in": [
      "unit-conversion-calibration"
    ],
    "owner": "quant-methodologist"
  },
  {
    "key": "BHP",
    "ko": "제동마력",
    "en": "Brake Horsepower",
    "definition": {
      "ko": "선박엔진의 출력을 나타내는 단위.",
      "en": "The unit expressing the output of a marine engine.",
      "ja": "舶用エンジンの出力を表す単位です。"
    },
    "definition_ko": "선박엔진의 출력을 나타내는 단위.",
    "why_it_matters": {
      "ko": "크랭크축 → 선박엔진 → 선박 프록시 체인에서 두 번째 홉(선박엔진)의 표준 단위다.",
      "en": "It is the standard unit for the second hop (marine engine) in the crankshaft → marine engine → ship proxy chain.",
      "ja": "クランクシャフト → 舶用エンジン → 船舶のプロキシチェーンにおいて、第2ホップ（舶用エンジン）の標準単位です。"
    },
    "why_it_matters_ko": "크랭크축 → 선박엔진 → 선박 프록시 체인에서 두 번째 홉(선박엔진)의 표준 단위다.",
    "category": "unit",
    "related": [
      "CGT"
    ],
    "used_in": [
      "proxy-industry-chain"
    ],
    "owner": "quant-methodologist"
  },
  {
    "key": "수주",
    "ko": "수주",
    "en": "Order Intake",
    "definition": {
      "ko": "신규로 계약이 체결된 물량.",
      "en": "The volume newly contracted.",
      "ja": "新たに契約が締結された量です。"
    },
    "definition_ko": "신규로 계약이 체결된 물량.",
    "why_it_matters": {
      "ko": "수주잔고·인도량과 혼동하면 예측 전체가 무너진다 — 시계열의 시작점(계약 시점)을 가리킨다.",
      "en": "Confusing it with order backlog or delivery breaks the entire forecast: it marks the starting point of the time series (contract time).",
      "ja": "受注残・引渡量と混同すると予測全体が崩れます。時系列の開始点（契約時点）を指します。"
    },
    "why_it_matters_ko": "수주잔고·인도량과 혼동하면 예측 전체가 무너진다 — 시계열의 시작점(계약 시점)을 가리킨다.",
    "category": "industry",
    "related": [
      "수주잔고",
      "인도"
    ],
    "used_in": [
      "proxy-industry-chain"
    ],
    "owner": "market-intelligence-agent"
  },
  {
    "key": "수주잔고",
    "ko": "수주잔고",
    "en": "Order Backlog",
    "definition": {
      "ko": "수주됐으나 아직 인도되지 않은 누적 물량.",
      "en": "The cumulative volume ordered but not yet delivered.",
      "ja": "受注されたがまだ引き渡されていない累積量です。"
    },
    "definition_ko": "수주됐으나 아직 인도되지 않은 누적 물량.",
    "why_it_matters": {
      "ko": "수주(계약 시점)와 인도(완료 시점)의 중간 재고 개념이다. 수주 시계열로 착각해 프록시 체인을 보정하면 시차(lag)가 이중으로 반영되는 오류가 생긴다.",
      "en": "It is the inventory concept between order intake (contract time) and delivery (completion time). Mistaking it for the order time series when calibrating a proxy chain double-counts the lag.",
      "ja": "受注（契約時点）と引渡（完了時点）の中間にあたる在庫の概念です。受注の時系列と勘違いしてプロキシチェーンを補正すると、時差（ラグ）が二重に反映される誤りが生じます。"
    },
    "why_it_matters_ko": "수주(계약 시점)와 인도(완료 시점)의 중간 재고 개념이다. 수주 시계열로 착각해 프록시 체인을 보정하면 시차(lag)가 이중으로 반영되는 오류가 생긴다.",
    "category": "industry",
    "related": [
      "수주",
      "인도"
    ],
    "used_in": [
      "proxy-industry-chain"
    ],
    "owner": "market-intelligence-agent"
  },
  {
    "key": "인도",
    "ko": "인도",
    "en": "Delivery",
    "exclude_phrases": [
      "인도 루피"
    ],
    "exclude_paths": [
      "admin.masterData.countryNames.",
      "admin.masterData.currencyNames."
    ],
    "definition": {
      "ko": "건조가 완료되어 발주처에 실제로 넘겨지는 시점.",
      "en": "The point at which construction is completed and the vessel is actually handed over to the orderer.",
      "ja": "建造が完了し、発注者に実際に引き渡される時点です。"
    },
    "definition_ko": "건조가 완료되어 발주처에 실제로 넘겨지는 시점.",
    "why_it_matters": {
      "ko": "매출 인식 시점과 가장 가까운 지표이나, 수주 대비 수년의 시차가 있어 수요 예측에 그대로 쓰면 시차 오류가 생긴다.",
      "en": "It is closest to revenue recognition timing, but it lags orders by years, so using it directly in demand forecasting creates timing errors.",
      "ja": "売上認識の時点に最も近い指標ですが、受注から数年遅れるため、需要予測にそのまま使うと時差の誤りが生じます。"
    },
    "why_it_matters_ko": "매출 인식 시점과 가장 가까운 지표이나, 수주 대비 수년의 시차가 있어 수요 예측에 그대로 쓰면 시차 오류가 생긴다.",
    "category": "industry",
    "related": [
      "수주",
      "수주잔고"
    ],
    "used_in": [
      "proxy-industry-chain"
    ],
    "owner": "market-intelligence-agent"
  },
  {
    "key": "선급",
    "ko": "선급 (형식승인)",
    "en": "Classification Society Type Approval",
    "definition": {
      "ko": "DNV·LR·ABS·KR 등 선급 기관이 조선기자재의 안전·품질 기준 부합을 인증하는 제도.",
      "en": "A scheme in which classification societies such as DNV, LR, ABS, and KR certify that marine equipment meets safety and quality standards.",
      "ja": "DNV・LR・ABS・KRなどの船級機関が、造船資材の安全・品質基準への適合を認証する制度です。"
    },
    "definition_ko": "DNV·LR·ABS·KR 등 선급 기관이 조선기자재의 안전·품질 기준 부합을 인증하는 제도.",
    "why_it_matters": {
      "ko": "조선기자재 사업 진출의 필수 인증이며, 인허가(permit)가 아니라 인증(certification)으로 별도 관리된다 — 없으면 팔 수 없다.",
      "en": "It is a mandatory certification for entering the marine equipment business and is managed separately as a certification, not a permit: without it, you cannot sell.",
      "ja": "造船資材事業に参入するための必須認証であり、許認可（permit）ではなく認証（certification）として別途管理されます。なければ販売できません。"
    },
    "why_it_matters_ko": "조선기자재 사업 진출의 필수 인증이며, 인허가(permit)가 아니라 인증(certification)으로 별도 관리된다 — 없으면 팔 수 없다.",
    "category": "industry",
    "aliases": [
      "형식승인"
    ],
    "related": [
      "Certification Transferability"
    ],
    "used_in": [
      "certification-roadmap"
    ],
    "owner": "certification-agent",
    "aliases_localized": {
      "en": [
        "Type approval"
      ],
      "ja": [
        "型式承認"
      ]
    }
  },
  {
    "key": "IMO Tier III",
    "ko": "IMO Tier III 규제",
    "en": "IMO Tier III Regulation",
    "definition": {
      "ko": "국제해사기구(IMO)의 선박 질소산화물(NOx) 배출 규제 3단계.",
      "en": "The third stage of the International Maritime Organization's nitrogen oxide (NOx) emission regulation for ships.",
      "ja": "国際海事機関（IMO）による船舶の窒素酸化物（NOx）排出規制の第3段階です。"
    },
    "definition_ko": "국제해사기구(IMO)의 선박 질소산화물(NOx) 배출 규제 3단계.",
    "why_it_matters": {
      "ko": "탈탄소·대체연료(메탄올·암모니아) 전환의 계기가 되는 규제로, 크랭크축 등 부품 사양과 수요 구조 자체를 바꾼다 — 대체·전환 위협 축의 대표 사례다.",
      "en": "It is the trigger for decarbonization and switching to alternative fuels (methanol, ammonia), changing component specifications such as crankshafts and the demand structure itself; a representative example of the substitution and transition threat axis.",
      "ja": "脱炭素化や代替燃料（メタノール・アンモニア）への転換の契機となる規制で、クランクシャフトなどの部品仕様と需要構造自体を変えます。代替・転換脅威軸の代表例です。"
    },
    "why_it_matters_ko": "탈탄소·대체연료(메탄올·암모니아) 전환의 계기가 되는 규제로, 크랭크축 등 부품 사양과 수요 구조 자체를 바꾼다 — 대체·전환 위협 축의 대표 사례다.",
    "category": "industry",
    "related": [
      "Value Chain Linkage"
    ],
    "used_in": [
      "regulatory-change-response"
    ],
    "owner": "certification-agent"
  },
  {
    "key": "KSIC",
    "ko": "한국표준산업분류",
    "en": "Korean Standard Industrial Classification",
    "definition": {
      "ko": "통계청이 정한 한국의 표준 산업 분류 체계.",
      "en": "Korea's standard industrial classification system established by Statistics Korea.",
      "ja": "統計庁が定めた韓国の標準産業分類体系です。"
    },
    "definition_ko": "통계청이 정한 한국의 표준 산업 분류 체계.",
    "why_it_matters": {
      "ko": "전방·전전방 산업을 연결하는 축이자 기준정보(md_industry)의 기준 코드 체계다. 이게 없으면 프록시 체인 자체를 구성할 수 없다. 산업 검색에서는 코드나 공식 명칭 대신 조선, 2차전지, 반도체 같은 통용어로도 찾을 수 있다(별칭마다 근거를 붙인 목록 lib/ksic-aliases.json, 별칭으로 찾은 결과를 먼저 보여 준다).",
      "en": "It is the axis linking downstream industries and the standard code system for master data (md_industry). Without it, a proxy chain cannot be constructed. Industry search also finds codes by common terms such as shipbuilding, batteries, and semiconductors (lib/ksic-aliases.json lists aliases with their basis, and alias results are shown first).",
      "ja": "川下・さらに川下の産業を結ぶ軸であり、基準情報（md_industry）の基準コード体系です。これがなければプロキシチェーン自体を構成できません。産業検索ではコードや公式名称ではなく、造船・二次電池・半導体のような一般語でも探せます（別名ごとに根拠を付けた一覧 lib/ksic-aliases.json、別名で見つかった結果を先に表示します）。"
    },
    "why_it_matters_ko": "전방·전전방 산업을 연결하는 축이자 기준정보(md_industry)의 기준 코드 체계다. 이게 없으면 프록시 체인 자체를 구성할 수 없다. 산업 검색에서는 코드나 공식 명칭 대신 조선, 2차전지, 반도체 같은 통용어로도 찾을 수 있다(별칭마다 근거를 붙인 목록 lib/ksic-aliases.json, 별칭으로 찾은 결과를 먼저 보여 준다).",
    "category": "industry",
    "aliases": [
      "KSIC 코드",
      "산업분류",
      "KSIC 별칭"
    ],
    "related": [
      "Proxy Chain"
    ],
    "used_in": [
      "master-data-governance"
    ],
    "owner": "data-architect",
    "aliases_localized": {
      "en": [
        "KSIC code",
        "Industry classification",
        "KSIC alias"
      ],
      "ja": [
        "KSICコード",
        "産業分類",
        "KSIC別名"
      ]
    }
  },
  {
    "key": "corp_code",
    "ko": "DART 고유번호",
    "en": "DART Corporation Code",
    "definition": {
      "ko": "금융감독원 DART(전자공시시스템)가 부여하는 기업 고유 식별번호.",
      "en": "The unique corporate identifier assigned by the Financial Supervisory Service's DART (electronic disclosure system).",
      "ja": "金融監督院のDART（電子公示システム）が付与する企業固有の識別番号です。"
    },
    "definition_ko": "금융감독원 DART(전자공시시스템)가 부여하는 기업 고유 식별번호.",
    "why_it_matters": {
      "ko": "기준정보(md_company)의 기준 코드이며 피어그룹(베타 산출)·타겟·경쟁사 식별의 앵커다.",
      "en": "It is the standard code for master data (md_company) and the anchor for identifying peer groups (beta calculation), targets, and competitors.",
      "ja": "基準情報（md_company）の基準コードであり、ピアグループ（ベータ算出）・対象・競合を識別するアンカーです。"
    },
    "why_it_matters_ko": "기준정보(md_company)의 기준 코드이며 피어그룹(베타 산출)·타겟·경쟁사 식별의 앵커다.",
    "category": "industry",
    "related": [
      "KSIC",
      "Peer Group"
    ],
    "used_in": [
      "master-data-governance"
    ],
    "owner": "data-architect"
  },
  {
    "key": "MktSizingBaseline",
    "ko": "기준 시장규모 산정",
    "en": "Baseline Market Sizing (Multi-source Cross-estimation)",
    "definition": {
      "ko": "URL 동일성이 서로 다른 검증 소스 3개 이상을 모아 기준연도 총시장 규모의 삼각검증값을 삼고, 모델 기억은 개수와 평균에서 빼며, 이상치는 명시적으로 제외하는 절차. systematic-market-sizing 2단계. 서로 다른 검증 소스가 0·1·2·3개 이상일 때 각각 모델 추정·단일 소스·교차 확인 부족·교차 확인 라벨이 붙는다.",
      "en": "The procedure (step 2 of systematic-market-sizing) of collecting three or more verified sources with distinct URL identities to triangulate base-year total market size, excluding model recollection from the count and average, and explicitly excluding outliers. With zero, one, two, or three or more distinct verified sources, the labels are model estimate, single source, insufficient cross-check, and cross-checked respectively.",
      "ja": "URL同一性が異なる検証ソースを3つ以上集め、基準年総市場規模の三角検証値とする手続きです。モデルの記憶は件数と平均から除き、外れ値は明示的に除外します。systematic-market-sizing の第2段階です。異なる検証ソースが0・1・2・3以上の場合に、それぞれモデル推計・単一ソース・相互確認不足・相互確認ラベルが付きます。"
    },
    "definition_ko": "URL 동일성이 서로 다른 검증 소스 3개 이상을 모아 기준연도 총시장 규모의 삼각검증값을 삼고, 모델 기억은 개수와 평균에서 빼며, 이상치는 명시적으로 제외하는 절차. systematic-market-sizing 2단계. 서로 다른 검증 소스가 0·1·2·3개 이상일 때 각각 모델 추정·단일 소스·교차 확인 부족·교차 확인 라벨이 붙는다.",
    "why_it_matters": {
      "ko": "이후 모든 권역·세그먼트 배분이 이 기준값으로 수렴하므로, 같은 문서를 여러 번 인용하거나 모델 기억을 출처로 세면 교차검증이 실제보다 강해 보이고 매트릭스 전체가 왜곡된다. 네 라벨이 앵커의 근거 강도를 그대로 드러낸다.",
      "en": "All later region and segment allocations converge on this baseline, so citing the same document multiple times or counting model memory as a source makes cross-validation look stronger than it is and distorts the whole matrix. The four labels expose the evidence strength of the anchor as-is.",
      "ja": "以降のすべての地域・セグメント配分がこの基準値に収束するため、同じ文書を何度も引用したりモデルの記憶を出典に数えたりすると、相互検証が実際より強く見え、マトリクス全体が歪みます。4つのラベルがアンカーの根拠の強さをそのまま示します。"
    },
    "why_it_matters_ko": "이후 모든 권역·세그먼트 배분이 이 기준값으로 수렴하므로, 같은 문서를 여러 번 인용하거나 모델 기억을 출처로 세면 교차검증이 실제보다 강해 보이고 매트릭스 전체가 왜곡된다. 네 라벨이 앵커의 근거 강도를 그대로 드러낸다.",
    "category": "industry",
    "aliases": [
      "앵커 삼각검증",
      "anchor triangulation",
      "기준규모 앵커링"
    ],
    "related": [
      "MktSizingAllocation",
      "MktSizingConsistency",
      "VerifiedSource",
      "ModelRecollection"
    ],
    "used_in": [
      "systematic-market-sizing"
    ],
    "owner": "market-intelligence-agent",
    "aliases_localized": {
      "en": [
        "Anchor triangulation",
        "anchor triangulation",
        "Baseline size anchoring"
      ],
      "ja": [
        "アンカーの三角検証",
        "アンカーの三角検証",
        "基準規模のアンカリング"
      ]
    }
  },
  {
    "key": "MktSizingAllocation",
    "ko": "권역·세그먼트 배분",
    "en": "Region and Segment Allocation",
    "definition": {
      "ko": "기준 시장규모를 권역 가중치와 세그먼트 믹스로 나누어 권역×세그먼트 셀을 만드는 절차. 권역 분할은 앵커 증거 풀의 가장 가까운 이름 있는 출처 하나를 그대로 채택하거나(평균 없음), 자격 출처가 없으면 명시적 미대조(ungrounded) 상태로 남긴다. 읽지 못한 값을 균등 배분으로 채우지 않으며, 분포를 이루지 못하는 배분 응답은 한 번 재시도한 뒤 실행을 멈춘다.",
      "en": "The procedure that splits the baseline market size by region weights and segment mix into region x segment cells. Regional splits either adopt the single closest named source in the anchor evidence pool as-is (no averaging) or remain explicitly ungrounded when no qualified source exists. Unread values are not filled with equal allocation, and an allocation response that fails to form a distribution is retried once and then stops execution.",
      "ja": "基準市場規模を地域ウェイトとセグメントミックスで分け、地域×セグメントのセルを作る手続きです。地域分割は、アンカー証拠プールの最も近い名前付き出典を1つそのまま採用するか（平均しない）、適格な出典がなければ明示的な未照合（ungrounded）状態のままにします。読めなかった値を均等配分で埋めず、分布を成さない配分応答は1回再試行した後に実行を止めます。"
    },
    "definition_ko": "기준 시장규모를 권역 가중치와 세그먼트 믹스로 나누어 권역×세그먼트 셀을 만드는 절차. 권역 분할은 앵커 증거 풀의 가장 가까운 이름 있는 출처 하나를 그대로 채택하거나(평균 없음), 자격 출처가 없으면 명시적 미대조(ungrounded) 상태로 남긴다. 읽지 못한 값을 균등 배분으로 채우지 않으며, 분포를 이루지 못하는 배분 응답은 한 번 재시도한 뒤 실행을 멈춘다.",
    "why_it_matters": {
      "ko": "출처가 말한 권역 구조를 버리고 모델 추정으로 다시 만들거나 균등 배분을 채워 넣으면 없는 구조를 있는 것처럼 저장하게 된다. 인용한 값과 모델 추정을 화면에서 구분해야 게이트와 밸류에이션 입력이 근거 등급을 속이지 않는다.",
      "en": "Discarding the regional structure a source reported and rebuilding it with model estimates or filling in equal allocation stores a structure that does not exist as if it did. Cited values and model estimates must be distinguished on screen so gate and valuation inputs do not inflate their evidence grade.",
      "ja": "出典が示した地域構造を捨ててモデル推計で作り直したり均等配分で埋めたりすると、存在しない構造を存在するかのように保存してしまいます。引用した値とモデル推計を画面で区別すべきであり、ゲートやバリュエーション入力が根拠等級を偽装してはいけません。"
    },
    "why_it_matters_ko": "출처가 말한 권역 구조를 버리고 모델 추정으로 다시 만들거나 균등 배분을 채워 넣으면 없는 구조를 있는 것처럼 저장하게 된다. 인용한 값과 모델 추정을 화면에서 구분해야 게이트와 밸류에이션 입력이 근거 등급을 속이지 않는다.",
    "category": "industry",
    "related": [
      "MktSizingBaseline",
      "MktSizingCellCagr",
      "RegionSharePrior",
      "UniformFallback"
    ],
    "used_in": [
      "systematic-market-sizing"
    ],
    "owner": "market-intelligence-agent"
  },
  {
    "key": "MktSizingCellCagr",
    "ko": "셀별 CAGR·시나리오 밴드",
    "en": "Per-cell CAGRs and Scenario Bands",
    "definition": {
      "ko": "권역×세그먼트 셀마다 개별 CAGR을 부여하고, 비관/기본/낙관 밴드(base×0.5~base×1.55, 소스 불일치 셀은 문서화된 wider override)를 붙이는 절차. 시나리오 적용은 글로벌 단일 CAGR이 아니라 각 권역의 자체 셀 CAGR 복리로 계산한다.",
      "en": "The procedure that assigns an individual CAGR to each region x segment cell and attaches a pessimistic/base/optimistic band (base × 0.5 to base × 1.55, with a documented wider override for source-mismatch cells). Scenario application compounds each region's own cell CAGR rather than using a single global CAGR.",
      "ja": "地域×セグメントのセルごとに個別のCAGRを付与し、悲観・基本・楽観のバンド（base×0.5〜base×1.55、ソース不一致のセルは文書化された wider override）を付ける手続きです。シナリオ適用はグローバル単一CAGRではなく、各地域の自セルCAGRの複利で計算します。"
    },
    "definition_ko": "권역×세그먼트 셀마다 개별 CAGR을 부여하고, 비관/기본/낙관 밴드(base×0.5~base×1.55, 소스 불일치 셀은 문서화된 wider override)를 붙이는 절차. 시나리오 적용은 글로벌 단일 CAGR이 아니라 각 권역의 자체 셀 CAGR 복리로 계산한다.",
    "why_it_matters": {
      "ko": "글로벌 단일 CAGR로 시나리오를 돌리면 광산 집중 권역과 규제 성장 권역의 차이가 지워져, 매트릭스가 존재하는 이유 자체가 사라진다.",
      "en": "Running scenarios with a single global CAGR erases differences between mining-concentrated regions and regulatory-growth regions, eliminating the very reason the matrix exists.",
      "ja": "グローバル単一CAGRでシナリオを回すと、鉱山集中地域と規制成長地域の差が消え、マトリクスが存在する理由そのものがなくなります。"
    },
    "why_it_matters_ko": "글로벌 단일 CAGR로 시나리오를 돌리면 광산 집중 권역과 규제 성장 권역의 차이가 지워져, 매트릭스가 존재하는 이유 자체가 사라진다.",
    "category": "industry",
    "aliases": [
      "scenario bands"
    ],
    "related": [
      "MktSizingAllocation",
      "MktSizingYearlyShare",
      "MktSizingConsistency"
    ],
    "used_in": [
      "systematic-market-sizing"
    ],
    "owner": "quant-methodologist",
    "aliases_localized": {
      "en": [
        "scenario bands"
      ],
      "ja": [
        "シナリオバンド"
      ]
    }
  },
  {
    "key": "MktSizingYearlyShare",
    "ko": "연도별 시장점유율 추이",
    "en": "Year-by-year Market-share Trend",
    "definition": {
      "ko": "각 셀의 기본 CAGR을 연도별로 복리 적용해 권역별 규모와 점유율의 연간 이동을 보여주는 심화 영역(4-A). 성장률(4단계)과 검증(5단계) 사이의 시장 구조 변화를 추적한다.",
      "en": "An enhanced view (4-A) applying each cell's base CAGR compounded year by year to show how regional size and share move annually. It tracks market structure changes between growth (step 4) and validation (step 5).",
      "ja": "各セルの基本CAGRを年ごとに複利適用し、地域別の規模とシェアの年間移動を示す深化領域（4-A）です。成長率（第4段階）と検証（第5段階）の間の市場構造変化を追跡します。"
    },
    "definition_ko": "각 셀의 기본 CAGR을 연도별로 복리 적용해 권역별 규모와 점유율의 연간 이동을 보여주는 심화 영역(4-A). 성장률(4단계)과 검증(5단계) 사이의 시장 구조 변화를 추적한다.",
    "why_it_matters": {
      "ko": "최종연도 증감만 보면 어느 권역이 언제 점유율을 바꾸는지 놓친다. 진입 시점 판단(S2 이후)의 핵심 입력이다.",
      "en": "Looking only at final-year change misses when and which region shifts share. It is a key input for entry-timing judgement (after S2).",
      "ja": "最終年の増減だけを見ると、どの地域がいつシェアを変えるのかを見落とします。参入時期の判断（S2以降）の重要な入力です。"
    },
    "why_it_matters_ko": "최종연도 증감만 보면 어느 권역이 언제 점유율을 바꾸는지 놓친다. 진입 시점 판단(S2 이후)의 핵심 입력이다.",
    "category": "industry",
    "related": [
      "MktSizingCellCagr"
    ],
    "used_in": [
      "systematic-market-sizing"
    ],
    "owner": "market-intelligence-agent"
  },
  {
    "key": "MktSizingConsistency",
    "ko": "성장률 정합성 확인",
    "en": "Growth-rate Consistency Check (Bottom-up vs Top-down)",
    "definition": {
      "ko": "매트릭스 롤업의 암시 글로벌 CAGR을 탑다운 컨센서스와 비교하는 내부 정합성 확인. 양쪽 모두 같은 부류의 소스로 소급되므로 독립적 확인이 아니다. 바텀업 CAGR이 변이점을 가진 계열이면 최근 구간 값만 담고 구간 목록과 기준(`single`/`last_leg`)을 함께 지닌다. 별도로 저장 전에는 권역·세그먼트 점유율·셀·가중치 합의 정합을 점검해 어긋나면 저장을 거부한다.",
      "en": "An internal consistency check comparing the implied global CAGR of the matrix roll-up with the top-down consensus. Both sides trace back to the same class of sources, so it is not an independent verification. If the bottom-up CAGR comes from a series with a change point, it carries only the recent segment value together with the segment list and basis (single/last_leg). Separately, before saving, region, segment share, cell, and weight-sum consistency are checked and saving is refused on mismatch.",
      "ja": "マトリクスの積み上げが示す含意グローバルCAGRを、トップダウンのコンセンサスと比較する内部整合性確認です。両者は同じ種類のソースにさかのぼるため、独立した確認ではありません。ボトムアップCAGRが変化点を持つ系列であれば、直近区間の値のみを区間一覧と基準（single/last_leg）とともに持ちます。別に保存前には地域・セグメントシェア・セル・重み合計の整合を点検し、ずれがあれば保存を拒否します。"
    },
    "definition_ko": "매트릭스 롤업의 암시 글로벌 CAGR을 탑다운 컨센서스와 비교하는 내부 정합성 확인. 양쪽 모두 같은 부류의 소스로 소급되므로 독립적 확인이 아니다. 바텀업 CAGR이 변이점을 가진 계열이면 최근 구간 값만 담고 구간 목록과 기준(`single`/`last_leg`)을 함께 지닌다. 별도로 저장 전에는 권역·세그먼트 점유율·셀·가중치 합의 정합을 점검해 어긋나면 저장을 거부한다.",
    "why_it_matters": {
      "ko": "이 확인을 독립적 검증처럼 표현하면 근거가 이중으로 세는 착시가 생긴다. 허용 오차 밖이면 배분을 재검토해야 하고, 사전 정합 점검을 통과하지 못한 버전은 저장되지 않는다.",
      "en": "Presenting this check as independent verification double-counts the evidence. Outside the tolerance, allocation must be re-examined, and versions failing the pre-save consistency check are not stored.",
      "ja": "この確認を独立した検証のように表現すると、根拠を二重に数える錯覚が生じます。許容誤差の外なら配分を見直す必要があり、事前整合点検を通らないバージョンは保存されません。"
    },
    "why_it_matters_ko": "이 확인을 독립적 검증처럼 표현하면 근거가 이중으로 세는 착시가 생긴다. 허용 오차 밖이면 배분을 재검토해야 하고, 사전 정합 점검을 통과하지 못한 버전은 저장되지 않는다.",
    "category": "industry",
    "aliases": [
      "정합성 체크",
      "consistency check"
    ],
    "related": [
      "MktSizingCellCagr",
      "MktSizingFilingValidation"
    ],
    "used_in": [
      "systematic-market-sizing"
    ],
    "owner": "quant-methodologist",
    "aliases_localized": {
      "en": [
        "Consistency check",
        "consistency check"
      ],
      "ja": [
        "整合性チェック",
        "整合性チェック"
      ]
    }
  },
  {
    "key": "MktSizingFilingValidation",
    "ko": "기업 공시 교차검증",
    "en": "Cross-validation Against Company Filings",
    "definition": {
      "ko": "카테고리 내 상장사의 연차·중간보고서 원문으로 매트릭스 주장을 검증하고, 구조적으로 검증 불가능한 항목(상위 보고 단위에 묻힌 카테고리 매출 등)은 검증 불가로 명시하는 절차.",
      "en": "The procedure that validates matrix claims against the annual and interim report texts of listed companies in the category, and explicitly marks structurally unverifiable items (such as category revenue buried in a higher reporting unit) as unverifiable.",
      "ja": "カテゴリ内の上場企業の年次・中間報告書原文でマトリクスの主張を検証し、構造的に検証不可能な項目（上位報告単位に埋もれたカテゴリ売上など）を検証不可と明示する手続きです。"
    },
    "definition_ko": "카테고리 내 상장사의 연차·중간보고서 원문으로 매트릭스 주장을 검증하고, 구조적으로 검증 불가능한 항목(상위 보고 단위에 묻힌 카테고리 매출 등)은 검증 불가로 명시하는 절차.",
    "why_it_matters": {
      "ko": "검증 불가가 '탐색 실패'인지 '공시 구조의 한계'인지 구분해야 유료 소스 투자 판단이 가능하고, 과대 확신을 막을 수 있다.",
      "en": "Distinguishing whether unverifiability is a search failure or a limit of the disclosure structure is necessary for paid-source investment decisions and prevents overconfidence.",
      "ja": "検証不可が「探索の失敗」なのか「開示構造の限界」なのかを区別できて初めて、有料ソースへの投資判断が可能になり、過剰な確信を防げます。"
    },
    "why_it_matters_ko": "검증 불가가 '탐색 실패'인지 '공시 구조의 한계'인지 구분해야 유료 소스 투자 판단이 가능하고, 과대 확신을 막을 수 있다.",
    "category": "industry",
    "aliases": [
      "1차 소스 교차검증",
      "first-party source cross-validation"
    ],
    "related": [
      "MktSizingConsistency",
      "MktSizingLimitations"
    ],
    "used_in": [
      "systematic-market-sizing",
      "company-intelligence"
    ],
    "owner": "market-intelligence-agent",
    "aliases_localized": {
      "en": [
        "1st-party source cross-validation",
        "first-party source cross-validation"
      ],
      "ja": [
        "1次ソースの相互検証",
        "一次ソースの相互検証"
      ]
    }
  },
  {
    "key": "MktSizingLimitations",
    "ko": "분석 한계 목록",
    "en": "Known-limitations List",
    "definition": {
      "ko": "판단적 보정, 소스 간 불일치, 외삽 불가 신호를 번호 붙여 고정하고 체인 등급 상한을 재확인하는 목록. 이 목록 없이는 매트릭스를 인용할 수 없다.",
      "en": "A numbered list fixing judgemental adjustments, source discrepancies, and non-extrapolatable signals, and reconfirming the chain-grade ceiling. The matrix cannot be cited without this list.",
      "ja": "判断的な補正、ソース間の不一致、外挿不可の信号を番号付きで固定し、チェーン等級の上限を再確認する一覧です。この一覧がなければマトリクスを引用できません。"
    },
    "definition_ko": "판단적 보정, 소스 간 불일치, 외삽 불가 신호를 번호 붙여 고정하고 체인 등급 상한을 재확인하는 목록. 이 목록 없이는 매트릭스를 인용할 수 없다.",
    "why_it_matters": {
      "ko": "한계를 숫자로 고정해야 다음 사이클에서 무엇을 먼저 해소할지 우선순위가 정해지고, 소비자의 과대 신뢰를 차단한다.",
      "en": "Fixing limitations as numbers sets priorities for what to resolve first in the next cycle and blocks excessive reliance by consumers.",
      "ja": "限界を数字で固定して初めて、次のサイクルで何を先に解消するかの優先順位が定まり、利用者の過剰な信頼を防ぎます。"
    },
    "why_it_matters_ko": "한계를 숫자로 고정해야 다음 사이클에서 무엇을 먼저 해소할지 우선순위가 정해지고, 소비자의 과대 신뢰를 차단한다.",
    "category": "industry",
    "aliases": [
      "한계 레지스터",
      "limitations register"
    ],
    "related": [
      "MktSizingFilingValidation",
      "MktSizingRegistry"
    ],
    "used_in": [
      "systematic-market-sizing"
    ],
    "owner": "market-intelligence-agent",
    "aliases_localized": {
      "en": [
        "Limitations register",
        "limitations register"
      ],
      "ja": [
        "制約レジスター",
        "制約レジスター"
      ]
    }
  },
  {
    "key": "MktSizingRegistry",
    "ko": "가정 레지스트리 등록",
    "en": "Assumption-registry Registration",
    "definition": {
      "ko": "동결된 매트릭스를 assumption 레지스트리에 조합당 1 row(kind='assumed', rationale + anchor_ref + TTL)로 기록하는 최종 절차. 레지스트리는 append-only다.",
      "en": "The final procedure that records the frozen matrix in the assumption registry as one row per combination (kind='assumed', rationale + anchor_ref + TTL). The registry is append-only.",
      "ja": "凍結したマトリクスを assumption レジストリに組み合わせごとに1行（kind='assumed'、rationale + anchor_ref + TTL）で記録する最終手続きです。レジストリは append-only です。"
    },
    "definition_ko": "동결된 매트릭스를 assumption 레지스트리에 조합당 1 row(kind='assumed', rationale + anchor_ref + TTL)로 기록하는 최종 절차. 레지스트리는 append-only다.",
    "why_it_matters": {
      "ko": "등록되지 않은 시장 분석은 게이트 심사에서 근거로 인정되지 않는다. recordAssumption 경로를 써야 rationale 필수 규칙(FR-DATA-07)이 강제된다.",
      "en": "An unregistered market analysis is not accepted as evidence at gate review. Using the recordAssumption path enforces the mandatory rationale rule (FR-DATA-07).",
      "ja": "登録されていない市場分析はゲート審査で根拠として認められません。recordAssumption の経路を使うことで、rationale 必須の規則（FR-DATA-07）が強制されます。"
    },
    "why_it_matters_ko": "등록되지 않은 시장 분석은 게이트 심사에서 근거로 인정되지 않는다. recordAssumption 경로를 써야 rationale 필수 규칙(FR-DATA-07)이 강제된다.",
    "category": "industry",
    "aliases": [
      "레지스트리 등록",
      "registry registration"
    ],
    "related": [
      "MktSizingLimitations"
    ],
    "used_in": [
      "systematic-market-sizing",
      "evidence-ledger"
    ],
    "owner": "market-intelligence-agent",
    "aliases_localized": {
      "en": [
        "Registry registration",
        "registry registration"
      ],
      "ja": [
        "レジストリ登録",
        "レジストリ登録"
      ]
    }
  },
  {
    "key": "VerifiedSource",
    "ko": "검증 소스",
    "en": "Verified Source",
    "definition": {
      "ko": "S1 step 2 앵커 증거 중 파이프라인이 실제로 URL을 가져와 발췌와 대조한 출처. 스킴·www·쿼리·추적 파라미터·조각·끝 슬래시를 제거한 URL 동일성이 같으면 라벨이 달라도 한 소스로 센다.",
      "en": "A source among the S1 step 2 anchor evidence whose URL the pipeline actually fetched and compared with excerpts. Sources with the same normalized URL identity (scheme, www, query, tracking parameters, fragment, and trailing slash removed) count as one source even if labeled differently.",
      "ja": "S1ステップ2のアンカー証拠のうち、パイプラインが実際にURLを取得し抜粋と照合した出典です。スキーム・www・クエリ・追跡パラメータ・フラグメント・末尾スラッシュを除いたURL同一性が同じなら、ラベルが異なっても1つのソースと数えます。"
    },
    "definition_ko": "S1 step 2 앵커 증거 중 파이프라인이 실제로 URL을 가져와 발췌와 대조한 출처. 스킴·www·쿼리·추적 파라미터·조각·끝 슬래시를 제거한 URL 동일성이 같으면 라벨이 달라도 한 소스로 센다.",
    "why_it_matters": {
      "ko": "앵커의 근거 강도는 행 수가 아니라 서로 다른 검증 소스 수로 정해진다. 같은 문서를 여러 번 인용하거나 모델 기억을 섞으면 교차검증이 있는 것처럼 보이므로, 개수와 네 라벨(0 모델 추정 / 1 단일 소스 / 2 교차 확인 부족 / 3개 이상 교차 확인)이 그 사실을 화면에 드러낸다.",
      "en": "The anchor's evidence strength is set by the number of distinct verified sources, not by row count. Citing the same document multiple times or mixing in model memory makes it look cross-validated, so the count and the four labels (0 model estimate / 1 single source / 2 insufficient cross-check / 3+ cross-checked) expose that fact on screen.",
      "ja": "アンカーの根拠の強さは行数ではなく、異なる検証ソースの数で決まります。同じ文書を何度も引用したりモデルの記憶を混ぜたりすると相互検証があるように見えるため、件数と4つのラベル（0 モデル推計／1 単一ソース／2 相互確認不足／3以上 相互確認）がその事実を画面に示します。"
    },
    "why_it_matters_ko": "앵커의 근거 강도는 행 수가 아니라 서로 다른 검증 소스 수로 정해진다. 같은 문서를 여러 번 인용하거나 모델 기억을 섞으면 교차검증이 있는 것처럼 보이므로, 개수와 네 라벨(0 모델 추정 / 1 단일 소스 / 2 교차 확인 부족 / 3개 이상 교차 확인)이 그 사실을 화면에 드러낸다.",
    "category": "industry",
    "aliases": [
      "verified evidence",
      "웹 접지 출처"
    ],
    "related": [
      "ModelRecollection",
      "MktSizingBaseline"
    ],
    "used_in": [
      "systematic-market-sizing"
    ],
    "owner": "quant-methodologist",
    "aliases_localized": {
      "en": [
        "verified evidence",
        "Web-grounded source"
      ],
      "ja": [
        "検証済みの証拠",
        "ウェブに基づく出典"
      ]
    }
  },
  {
    "key": "ModelRecollection",
    "ko": "모델 기억",
    "en": "Model Recollection",
    "definition": {
      "ko": "S1 step 2 앵커 후보 중 모델이 기억으로 제시한 출처. 링크가 없거나 링크가 있어도 파이프라인이 그 URL을 가져온 적이 없으면 모델 기억으로 분류하며, 화면에는 `모델 기억 — 근거 미확인`으로 표시된다.",
      "en": "A source among the S1 step 2 anchor candidates presented from the model's memory. It is classified as model recollection if there is no link or if the pipeline never fetched that URL, and is shown on screen as model recollection — evidence unverified.",
      "ja": "S1ステップ2のアンカー候補のうち、モデルが記憶から提示した出典です。リンクがないか、リンクがあってもパイプラインがそのURLを取得したことがなければモデル記憶に分類し、画面には「モデル記憶 — 根拠未確認」と表示します。"
    },
    "definition_ko": "S1 step 2 앵커 후보 중 모델이 기억으로 제시한 출처. 링크가 없거나 링크가 있어도 파이프라인이 그 URL을 가져온 적이 없으면 모델 기억으로 분류하며, 화면에는 `모델 기억 — 근거 미확인`으로 표시된다.",
    "why_it_matters": {
      "ko": "모델은 그럴듯한 보고서 이름과 URL을 지어낼 수 있으므로, 이것을 출처로 세면 앵커 총액이 인용 근거 없이 결정된다. 모델 기억은 목록에 투명하게 남기되 중앙값·평균·이상치 판정·출처 개수·권역 prior 후보에서 제외해야 한다.",
      "en": "Models can invent plausible report titles and URLs, so counting them as sources lets the anchor total be determined without citation. Model recollections must remain transparently in the list but be excluded from the median, mean, outlier judgement, source count, and region prior candidates.",
      "ja": "モデルはもっともらしい報告書名とURLを捏造しうるため、これを出典に数えるとアンカー総額が引用根拠なしに決まります。モデル記憶は一覧に透明に残しつつ、中央値・平均・外れ値判定・出典件数・地域 prior 候補から除外する必要があります。"
    },
    "why_it_matters_ko": "모델은 그럴듯한 보고서 이름과 URL을 지어낼 수 있으므로, 이것을 출처로 세면 앵커 총액이 인용 근거 없이 결정된다. 모델 기억은 목록에 투명하게 남기되 중앙값·평균·이상치 판정·출처 개수·권역 prior 후보에서 제외해야 한다.",
    "category": "industry",
    "aliases": [
      "LLM recollection",
      "recollection",
      "기억 출처"
    ],
    "related": [
      "VerifiedSource",
      "MktSizingBaseline",
      "RegionSharePrior"
    ],
    "used_in": [
      "systematic-market-sizing"
    ],
    "owner": "quant-methodologist",
    "aliases_localized": {
      "en": [
        "LLM recollection",
        "recollection",
        "Recollection source"
      ],
      "ja": [
        "LLMの記憶",
        "記憶",
        "記憶による出典"
      ]
    }
  },
  {
    "key": "RegionSharePrior",
    "ko": "권역 사전",
    "en": "Region Share Prior",
    "definition": {
      "ko": "앵커 증거 풀의 출처가 공표한 권역 분할을 S1 step 3의 권역 가중치 prior로 채택하는 장치. 매출 기준·6권역·기간 거리 2년 이내·같은 시장 정의 등 하드 제외 조건을 통과한 출처를 다섯 순위 키로 정렬해 첫 한 곳만 채택하고, 출처를 평균하거나 가중 평균하지 않는다. 자격 출처가 없으면 상태를 `none`으로 남기고 미대조 라벨을 단다.",
      "en": "A mechanism that adopts the regional split published by a source in the anchor evidence pool as the region-weight prior for S1 step 3. Sources passing hard exclusion conditions (revenue basis, six regions, period distance within two years, same market definition) are sorted by five ranking keys and only the first is adopted, never averaging or weighted-averaging sources. With no qualified source, status remains none with an ungrounded label.",
      "ja": "アンカー証拠プールの出典が公表した地域分割を、S1ステップ3の地域ウェイト prior として採用する仕組みです。売上基準・6地域・期間距離2年以内・同じ市場定義などのハード除外条件を通過した出典を5つの順位キーで並べ、最初の1つだけを採用し、出典を平均したり加重平均したりしません。適格な出典がなければ状態を none のままにし、未照合ラベルを付けます。"
    },
    "definition_ko": "앵커 증거 풀의 출처가 공표한 권역 분할을 S1 step 3의 권역 가중치 prior로 채택하는 장치. 매출 기준·6권역·기간 거리 2년 이내·같은 시장 정의 등 하드 제외 조건을 통과한 출처를 다섯 순위 키로 정렬해 첫 한 곳만 채택하고, 출처를 평균하거나 가중 평균하지 않는다. 자격 출처가 없으면 상태를 `none`으로 남기고 미대조 라벨을 단다.",
    "why_it_matters": {
      "ko": "앵커가 이미 읽은 지리 증거를 버리고 모델이 권역 구조를 다시 지어내던 문제를 막는다. 한 출처를 이름과 함께 인용하고 건너뛴 후보·편차·불일치를 기록하므로 '이 권역 가중치가 왜 이 값인가'를 재계산으로 확인할 수 있다.",
      "en": "It prevents discarding the geographic evidence the anchor already read and having the model rebuild the regional structure. One source is cited by name while skipped candidates, deviations, and mismatches are recorded, so why a region weight has its value can be verified by recalculation.",
      "ja": "アンカーがすでに読んだ地理的証拠を捨て、モデルが地域構造を作り直す問題を防ぎます。1つの出典を名前とともに引用し、スキップした候補・偏差・不一致を記録するため、「この地域ウェイトがなぜこの値か」を再計算で確認できます。"
    },
    "why_it_matters_ko": "앵커가 이미 읽은 지리 증거를 버리고 모델이 권역 구조를 다시 지어내던 문제를 막는다. 한 출처를 이름과 함께 인용하고 건너뛴 후보·편차·불일치를 기록하므로 '이 권역 가중치가 왜 이 값인가'를 재계산으로 확인할 수 있다.",
    "category": "industry",
    "aliases": [
      "region prior",
      "권역 분해 prior",
      "region-share prior"
    ],
    "related": [
      "MktSizingAllocation",
      "VerifiedSource",
      "UniformFallback"
    ],
    "used_in": [
      "systematic-market-sizing"
    ],
    "owner": "quant-methodologist",
    "aliases_localized": {
      "en": [
        "region prior",
        "Region breakdown prior",
        "region-share prior"
      ],
      "ja": [
        "地域の事前分布",
        "地域分解のprior",
        "地域シェアの事前分布"
      ]
    }
  },
  {
    "key": "UniformFallback",
    "ko": "균등 폴백",
    "en": "Uniform-Fallback",
    "definition": {
      "ko": "step 3 배분 응답에서 읽지 못한 권역 가중치·세그먼트 믹스를 코드가 100÷권역 수 같은 균등 값으로 채우던 옛 폴백. 이제 새로 만들지 않으며, 누락·비유한·음수 값은 배분 응답 전체를 사용 불가로 처리해 한 번 재시도한 뒤 실행을 멈춘다.",
      "en": "The old fallback in which step 3 allocation responses filled unread region weights or segment mixes with equal values such as 100 ÷ number of regions. It is no longer created; missing, non-finite, or negative values make the whole allocation response unusable, retried once, and then execution stops.",
      "ja": "ステップ3の配分応答で読めなかった地域ウェイトやセグメントミックスを、100÷地域数などの均等値で埋めていた旧フォールバックです。現在は新たに作らず、欠落・非有限・負の値は配分応答全体を使用不可として扱い、1回再試行した後に実行を止めます。"
    },
    "definition_ko": "step 3 배분 응답에서 읽지 못한 권역 가중치·세그먼트 믹스를 코드가 100÷권역 수 같은 균등 값으로 채우던 옛 폴백. 이제 새로 만들지 않으며, 누락·비유한·음수 값은 배분 응답 전체를 사용 불가로 처리해 한 번 재시도한 뒤 실행을 멈춘다.",
    "why_it_matters": {
      "ko": "균등 폴백은 추정이 아니라 산술이라 권역·세그먼트 구조에 대한 정보가 없고, 화면에는 모델 추정 가중치처럼 보여 심사자를 속인다. 규칙 이전에 저장된 폴백 산출물은 다시 쓰지 않고 읽을 때 빨간 배너로 분석에 사용하지 말라고 표시한다.",
      "en": "Uniform fallback is arithmetic, not an estimate, so it carries no information about regional or segment structure, yet looks like model-estimated weights on screen and misleads reviewers. Fallback outputs saved before the rule are not rewritten but flagged with a red banner on read as not usable for analysis.",
      "ja": "均等フォールバックは推計ではなく算術であり、地域・セグメント構造についての情報がありません。それなのに画面ではモデル推計の重みのように見え、審査者を欺きます。規則以前に保存されたフォールバック産出物は書き換えず、読み取り時に赤いバナーで分析に使わないよう表示します。"
    },
    "why_it_matters_ko": "균등 폴백은 추정이 아니라 산술이라 권역·세그먼트 구조에 대한 정보가 없고, 화면에는 모델 추정 가중치처럼 보여 심사자를 속인다. 규칙 이전에 저장된 폴백 산출물은 다시 쓰지 않고 읽을 때 빨간 배너로 분석에 사용하지 말라고 표시한다.",
    "category": "industry",
    "aliases": [
      "uniform prior",
      "균등 prior",
      "균등 배분 폴백"
    ],
    "related": [
      "MktSizingAllocation",
      "RegionSharePrior"
    ],
    "used_in": [
      "systematic-market-sizing"
    ],
    "owner": "quant-methodologist",
    "aliases_localized": {
      "en": [
        "uniform prior",
        "Uniform prior",
        "Uniform allocation fallback"
      ],
      "ja": [
        "一様事前分布",
        "均等prior",
        "均等配分フォールバック"
      ]
    }
  },
  {
    "key": "CagrLeg",
    "ko": "변이점·구간별 CAGR",
    "en": "CAGR Leg (Direction-Change Segmentation)",
    "definition": {
      "ko": "계열의 추세를 먼저 Theil–Sen으로 추정한 뒤, 방향이 반대이고 적합 오차가 60% 이상 줄며 두 번째 구간 이동폭이 첫 구간의 30% 이상인 내부 변이점 하나만 채택해 구간별로 계산하는 CAGR. 구간마다 점 3개 이상이 필요하고, 채택되면 기간 전체 머리 성장률을 내지 않으며, 두 구간은 (1+g₁)^n₁ × (1+g₂)^n₂ = end/start로 전체 변화와 맞아야 한다.",
      "en": "A CAGR computed by first estimating the series trend with Theil–Sen, then adopting only one internal change point where the direction reverses, fit error drops by at least 60%, and the second segment's move is at least 30% of the first segment's, and computing per segment. Each segment needs at least three points; once adopted, no whole-period headline growth rate is produced, and the two segments must satisfy (1+g1)^n1 × (1+g2)^n2 = end/start.",
      "ja": "系列の傾向をまず Theil–Sen で推定し、方向が逆で適合誤差が60%以上減り、第2区間の移動幅が第1区間の30%以上である内部変化点を1つだけ採用して区間ごとに計算するCAGRです。区間ごとに3点以上が必要で、採用されると期間全体の見出し成長率は出しません。2区間は (1+g1)^n1 × (1+g2)^n2 = end/start で全体の変化と一致しなければなりません。"
    },
    "definition_ko": "계열의 추세를 먼저 Theil–Sen으로 추정한 뒤, 방향이 반대이고 적합 오차가 60% 이상 줄며 두 번째 구간 이동폭이 첫 구간의 30% 이상인 내부 변이점 하나만 채택해 구간별로 계산하는 CAGR. 구간마다 점 3개 이상이 필요하고, 채택되면 기간 전체 머리 성장률을 내지 않으며, 두 구간은 (1+g₁)^n₁ × (1+g₂)^n₂ = end/start로 전체 변화와 맞아야 한다.",
    "why_it_matters": {
      "ko": "상승 뒤 하락한 계열의 평균 CAGR은 계열의 어느 시점에서도 참이 아닌 잔여값인데, 그 숫자가 루브릭 임계값과 사업성 전제로 흘러간다. 변이점을 채택한 저장 경로는 최근 구간 값만 단독으로 인쇄하지 않고 구간 목록과 기준(`single`/`last_leg`)을 함께 남긴다.",
      "en": "For a series that rises then falls, the average CAGR is a residual value that is not true at any point in the series, yet that number flows into rubric thresholds and feasibility assumptions. A save path that adopts a change point prints more than the recent segment value alone and records the segment list and basis (single/last_leg).",
      "ja": "上昇後に下落した系列の平均CAGRは、系列のどの時点でも真でない残差値ですが、その数字がルーブリックの閾値や事業性前提に流れます。変化点を採用した保存経路は、直近区間の値だけを単独で印字せず、区間一覧と基準（single/last_leg）を併記します。"
    },
    "why_it_matters_ko": "상승 뒤 하락한 계열의 평균 CAGR은 계열의 어느 시점에서도 참이 아닌 잔여값인데, 그 숫자가 루브릭 임계값과 사업성 전제로 흘러간다. 변이점을 채택한 저장 경로는 최근 구간 값만 단독으로 인쇄하지 않고 구간 목록과 기준(`single`/`last_leg`)을 함께 남긴다.",
    "category": "industry",
    "aliases": [
      "CAGR leg",
      "변이점",
      "구간별 CAGR",
      "cagr leg segmentation"
    ],
    "related": [
      "MktSizingCellCagr"
    ],
    "used_in": [
      "systematic-market-sizing"
    ],
    "owner": "quant-methodologist",
    "aliases_localized": {
      "en": [
        "CAGR leg",
        "Variation point",
        "CAGR by segment",
        "cagr leg segmentation"
      ],
      "ja": [
        "CAGR区間",
        "変異点",
        "区間別CAGR",
        "cagr区間の分割"
      ]
    }
  },
  {
    "key": "SegmentAxisBasis",
    "ko": "세그먼트 축 근거",
    "en": "Segment Axis Basis",
    "definition": {
      "ko": "매트릭스의 세그먼트 축이 어디서 왔는지 남기는 표시. 출처가 시장 구분을 말했으면 그 분류를 그대로 채택한 `source`, 출처가 없어 리서치나 큐레이션 목록으로 도출했으면 `research`, 그것도 없으면 `generic`, 규칙 이전 버전은 근거 미기록이다.",
      "en": "A marker recording where the matrix's segment axis came from: source when a source stated a market split and it was adopted as-is, research when derived from research or curated lists without a source, generic when neither exists, and no basis recorded for versions before the rule.",
      "ja": "マトリクスのセグメント軸がどこから来たかを残す表示です。出典が市場区分を示したならその分類をそのまま採用した source、出典がなくリサーチやキュレーション一覧から導出したなら research、それもなければ generic、規則以前のバージョンは根拠未記録です。"
    },
    "definition_ko": "매트릭스의 세그먼트 축이 어디서 왔는지 남기는 표시. 출처가 시장 구분을 말했으면 그 분류를 그대로 채택한 `source`, 출처가 없어 리서치나 큐레이션 목록으로 도출했으면 `research`, 그것도 없으면 `generic`, 규칙 이전 버전은 근거 미기록이다.",
    "why_it_matters": {
      "ko": "축은 매트릭스의 모든 셀 키이고 S2 대상 범위·전파·보정이 참조하므로, 우리가 만든 축이 산업의 공표 구조처럼 보이면 모든 하위 판단이 잘못된 전제 위에 선다. 리서치 기반과 범용 기본값을 라벨로 구분해야 독자가 인용과 판단을 섞지 않는다.",
      "en": "The axis is the key of every matrix cell and is referenced by S2 target scope, propagation, and corrections. If an axis we made looks like the industry's published structure, every downstream judgement stands on a false premise. Research-based and generic defaults must be distinguished by label so readers do not mix citation and judgement.",
      "ja": "軸はマトリクスのすべてのセルキーであり、S2の対象範囲・伝播・補正が参照するため、当社が作った軸が産業の公表構造のように見えると、すべての下位判断が誤った前提に立ちます。リサーチ基盤と汎用既定値をラベルで区別し、読者が引用と判断を混ぜないようにする必要があります。"
    },
    "why_it_matters_ko": "축은 매트릭스의 모든 셀 키이고 S2 대상 범위·전파·보정이 참조하므로, 우리가 만든 축이 산업의 공표 구조처럼 보이면 모든 하위 판단이 잘못된 전제 위에 선다. 리서치 기반과 범용 기본값을 라벨로 구분해야 독자가 인용과 판단을 섞지 않는다.",
    "category": "industry",
    "aliases": [
      "segment axis basis",
      "세그먼트 축 출처",
      "segment taxonomy basis"
    ],
    "related": [
      "MktSizingAllocation"
    ],
    "used_in": [
      "systematic-market-sizing"
    ],
    "owner": "quant-methodologist",
    "aliases_localized": {
      "en": [
        "segment axis basis",
        "Segment axis source",
        "segment taxonomy basis"
      ],
      "ja": [
        "セグメント軸の根拠",
        "セグメント軸の出典",
        "セグメント分類の根拠"
      ]
    }
  },
  {
    "key": "HumanCorrection",
    "ko": "사람 보정",
    "en": "Human Correction",
    "definition": {
      "ko": "S1 저장 버전의 입력(앵커·권역 가중치·세그먼트 믹스·셀별 CAGR·시나리오 밴드)만 바꾸는 단일 쓰기 경로. 서버가 미리보기에서 모든 셀과 파생 수치를 다시 유도하고 저장 전 정합 점검을 통과할 때만 새 버전을 덧붙이며, 보정 이력과 보정 전 생성 표시를 함께 남긴다.",
      "en": "The single write path that changes only the inputs of a saved S1 version (anchor, region weights, segment mix, per-cell CAGR, scenario bands). The server re-derives every cell and derived number in a preview and appends a new version only when it passes the pre-save consistency check, keeping the correction history and a display marking the pre-correction generation.",
      "ja": "保存済みS1バージョンの入力（アンカー・地域ウェイト・セグメントミックス・セル別CAGR・シナリオバンド）だけを変える単一書き込み経路です。サーバーがプレビューですべてのセルと派生数値を再導出し、保存前の整合点検に通ったときだけ新しいバージョンを追加し、補正履歴と補正前の生成表示を併記します。"
    },
    "definition_ko": "S1 저장 버전의 입력(앵커·권역 가중치·세그먼트 믹스·셀별 CAGR·시나리오 밴드)만 바꾸는 단일 쓰기 경로. 서버가 미리보기에서 모든 셀과 파생 수치를 다시 유도하고 저장 전 정합 점검을 통과할 때만 새 버전을 덧붙이며, 보정 이력과 보정 전 생성 표시를 함께 남긴다.",
    "why_it_matters": {
      "ko": "셀 크기나 파생 합계를 사람이 직접 넣으면 매트릭스가 서로 어긋난 숫자를 싣게 된다. 입력만 바꾸고 전부 다시 계산해야 보정 뒤에도 권역·세그먼트·성장률이 한 사슬로 맞고, 어떤 판단이 언제 바뀌었는지가 버전에 남는다.",
      "en": "If a person directly enters cell sizes or derived totals, the matrix carries numbers that do not agree. Changing only inputs and recalculating everything keeps region, segment, and growth rates consistent in one chain after correction, and records in the version which judgement changed and when.",
      "ja": "セルサイズや派生合計を人が直接入れれば、マトリクスは互いに食い違う数値を載せます。入力だけを変えてすべて再計算すれば、補正後も地域・セグメント・成長率が一つの連鎖で整合し、どの判断がいつ変わったかがバージョンに残ります。"
    },
    "why_it_matters_ko": "셀 크기나 파생 합계를 사람이 직접 넣으면 매트릭스가 서로 어긋난 숫자를 싣게 된다. 입력만 바꾸고 전부 다시 계산해야 보정 뒤에도 권역·세그먼트·성장률이 한 사슬로 맞고, 어떤 판단이 언제 바뀌었는지가 버전에 남는다.",
    "category": "industry",
    "aliases": [
      "manual correction",
      "저장된 버전 보정",
      "S1 correction"
    ],
    "related": [
      "MktSizingAllocation",
      "MktSizingConsistency",
      "PropagationItem"
    ],
    "used_in": [
      "systematic-market-sizing"
    ],
    "owner": "quant-methodologist",
    "aliases_localized": {
      "en": [
        "manual correction",
        "Saved version correction",
        "S1 correction"
      ],
      "ja": [
        "手動補正",
        "保存済みバージョンの補正",
        "S1補正"
      ]
    }
  },
  {
    "key": "PropagationItem",
    "ko": "전파 항목",
    "en": "Propagation Item",
    "definition": {
      "ko": "S1 보정이 가치사슬로 연결된 산업(깊이 1·2)에 남기는 알림 행. 보정된 산업이 받는 산업의 고객이면 `반영 필요`, 공급자면 `참고`로 분류하고, 다른 산업의 숫자를 다시 쓰는 경로는 사람이 시작하는 재분석뿐이다. 무시에는 사유가 필요하고 산업별 배치는 5개로 제한된다.",
      "en": "A notice row that an S1 correction leaves for industries linked by the value chain (depth 1 or 2). If the corrected industry is a customer of the receiving industry it is classified as action needed; if it is a supplier, as reference. The only path that rewrites another industry's numbers is a human-initiated re-analysis. Ignoring requires a reason, and items per industry are capped at five.",
      "ja": "S1補正がバリューチェーンでつながる産業（深さ1・2）に残す通知行です。補正された産業が受け取る産業の顧客なら「反映必要」、供給者なら「参考」に分類し、他の産業の数値を書き直す経路は人が始める再分析だけです。無視には理由が必要で、産業別の配置は5件に制限されます。"
    },
    "definition_ko": "S1 보정이 가치사슬로 연결된 산업(깊이 1·2)에 남기는 알림 행. 보정된 산업이 받는 산업의 고객이면 `반영 필요`, 공급자면 `참고`로 분류하고, 다른 산업의 숫자를 다시 쓰는 경로는 사람이 시작하는 재분석뿐이다. 무시에는 사유가 필요하고 산업별 배치는 5개로 제한된다.",
    "why_it_matters": {
      "ko": "연결 산업의 숫자를 조용히 다시 쓰면 어느 분석이 어떤 근거로 바뀌었는지 잃는다. 항목으로 남기고 사람이 재분석을 시작하게 해야 전파가 감사 가능한 판단으로 남고, 방향에 따라 재분석이 필요한 산업과 참고만 하면 되는 산업을 구분할 수 있다.",
      "en": "Silently rewriting a linked industry's numbers loses which analysis changed on what basis. Leaving an item and letting a person start re-analysis keeps propagation as an auditable judgement and distinguishes industries that need re-analysis from those that only need reference by direction.",
      "ja": "連結産業の数値を黙って書き直すと、どの分析がどの根拠で変わったかを失います。項目として残し、人が再分析を始めるようにすれば、伝播が監査可能な判断として残り、方向に応じて再分析が必要な産業と参考だけの産業を区別できます。"
    },
    "why_it_matters_ko": "연결 산업의 숫자를 조용히 다시 쓰면 어느 분석이 어떤 근거로 바뀌었는지 잃는다. 항목으로 남기고 사람이 재분석을 시작하게 해야 전파가 감사 가능한 판단으로 남고, 방향에 따라 재분석이 필요한 산업과 참고만 하면 되는 산업을 구분할 수 있다.",
    "category": "industry",
    "aliases": [
      "전파 알림",
      "propagation notice",
      "value-chain propagation"
    ],
    "related": [
      "HumanCorrection"
    ],
    "used_in": [
      "systematic-market-sizing"
    ],
    "owner": "quant-methodologist",
    "aliases_localized": {
      "en": [
        "Propagation notice",
        "propagation notice",
        "value-chain propagation"
      ],
      "ja": [
        "伝播通知",
        "伝播通知",
        "バリューチェーン伝播"
      ]
    }
  },
  {
    "key": "기업결합신고",
    "ko": "기업결합신고",
    "en": "Merger Control Filing",
    "definition": {
      "ko": "M&A 시 관할 경쟁당국에 기업결합을 사전 또는 사후 신고하는 절차(한국 공정거래법 기준).",
      "en": "The procedure of filing a merger or acquisition with the competent competition authority in advance or after the fact (under Korea's Fair Trade Act).",
      "ja": "M&Aの際に、所管の競争当局へ企業結合を事前または事後で届け出る手続きです（韓国の公正取引法基準）。"
    },
    "definition_ko": "M&A 시 관할 경쟁당국에 기업결합을 사전 또는 사후 신고하는 절차(한국 공정거래법 기준).",
    "why_it_matters": {
      "ko": "다중 관할(KR·US·EU·CN 등) 동시 신고가 필요할 수 있고, 신고 지연이 클로징 지연 → IRR 하락으로 직결된다.",
      "en": "Simultaneous filings in multiple jurisdictions (KR, US, EU, CN, etc.) may be required, and filing delays directly delay closing and lower IRR.",
      "ja": "複数地域（韓国・米国・EU・中国など）での同時届出が必要になることがあり、届出の遅れがクロージングの遅延、ひいてはIRR低下に直結します。"
    },
    "why_it_matters_ko": "다중 관할(KR·US·EU·CN 등) 동시 신고가 필요할 수 있고, 신고 지연이 클로징 지연 → IRR 하락으로 직결된다.",
    "category": "legal",
    "aliases": [
      "Merger Control"
    ],
    "related": [
      "HSR",
      "Gun-Jumping",
      "HHI"
    ],
    "used_in": [
      "antitrust-screening"
    ],
    "owner": "antitrust-agent",
    "aliases_localized": {
      "en": [
        "Merger Control"
      ],
      "ja": [
        "企業結合規制"
      ]
    }
  },
  {
    "key": "HSR",
    "ko": "HSR 신고",
    "en": "Hart-Scott-Rodino Filing",
    "definition": {
      "ko": "미국의 기업결합 사전신고 제도(Hart-Scott-Rodino Antitrust Improvements Act).",
      "en": "The pre-merger notification regime in the United States (Hart-Scott-Rodino Antitrust Improvements Act).",
      "ja": "米国の企業結合事前届出制度（Hart-Scott-Rodino Antitrust Improvements Act）です。"
    },
    "definition_ko": "미국의 기업결합 사전신고 제도(Hart-Scott-Rodino Antitrust Improvements Act).",
    "why_it_matters": {
      "ko": "신고 기준액(threshold)을 초과하면 필수이며, 대기기간(waiting period)이 클로징 일정에 직접 영향을 준다.",
      "en": "Filing is mandatory above the threshold, and the waiting period directly affects the closing schedule.",
      "ja": "届出基準額（threshold）を超えると必須となり、待機期間（waiting period）がクロージング日程に直接影響します。"
    },
    "why_it_matters_ko": "신고 기준액(threshold)을 초과하면 필수이며, 대기기간(waiting period)이 클로징 일정에 직접 영향을 준다.",
    "category": "legal",
    "related": [
      "기업결합신고",
      "CFIUS"
    ],
    "used_in": [
      "antitrust-screening"
    ],
    "owner": "antitrust-agent"
  },
  {
    "key": "CFIUS",
    "ko": "미국 외국인투자심사위원회",
    "en": "Committee on Foreign Investment in the United States",
    "definition": {
      "ko": "외국인의 미국 기업 인수를 국가안보 관점에서 심사하는 미국 정부 위원회.",
      "en": "The US government committee that reviews foreign acquisitions of US companies from a national security perspective.",
      "ja": "外国企業による米国企業の買収を国家安全保障の観点から審査する米国政府の委員会です。"
    },
    "definition_ko": "외국인의 미국 기업 인수를 국가안보 관점에서 심사하는 미국 정부 위원회.",
    "why_it_matters": {
      "ko": "해외(미국) M&A 시 외국인투자 심사 필수 검토 축 중 하나이며, region-profiles에서 지역별 요건으로 관리된다.",
      "en": "It is one of the mandatory foreign-investment review axes in overseas (US) M&A and is managed as a regional requirement in region-profiles.",
      "ja": "海外（米国）M&Aにおける外国投資審査の必須検討軸の1つであり、region-profiles で地域別要件として管理されます。"
    },
    "why_it_matters_ko": "해외(미국) M&A 시 외국인투자 심사 필수 검토 축 중 하나이며, region-profiles에서 지역별 요건으로 관리된다.",
    "category": "legal",
    "related": [
      "기업결합신고"
    ],
    "used_in": [
      "regulatory-screening"
    ],
    "owner": "region-lead"
  },
  {
    "key": "Gun-Jumping",
    "ko": "사전 통합행위 금지",
    "en": "Gun-Jumping",
    "definition": {
      "ko": "기업결합신고 승인(클리어런스) 전에 실질적인 통합 행위를 하는 것. 대부분의 관할에서 제재 대상이다.",
      "en": "Taking substantive integration actions before merger clearance is granted. Sanctioned in most jurisdictions.",
      "ja": "企業結合届出の承認（クリアランス）前に実質的な統合行為を行うことです。ほとんどの地域で制裁の対象です。"
    },
    "definition_ko": "기업결합신고 승인(클리어런스) 전에 실질적인 통합 행위를 하는 것. 대부분의 관할에서 제재 대상이다.",
    "why_it_matters": {
      "ko": "신고 필요 관할에서는 승인 전 어떠한 통합 행위도 진행할 수 없다 — 절차 체크리스트에 강제 항목으로 들어간다.",
      "en": "In jurisdictions requiring notification, no integration action may proceed before clearance — it is a mandatory item in the procedure checklist.",
      "ja": "届出が必要な地域では、承認前にいかなる統合行為も進められません。手続きチェックリストの強制項目になります。"
    },
    "why_it_matters_ko": "신고 필요 관할에서는 승인 전 어떠한 통합 행위도 진행할 수 없다 — 절차 체크리스트에 강제 항목으로 들어간다.",
    "category": "legal",
    "related": [
      "기업결합신고"
    ],
    "used_in": [
      "antitrust-screening"
    ],
    "owner": "antitrust-agent"
  },
  {
    "key": "HHI",
    "ko": "허핀달-허쉬만 지수",
    "en": "Herfindahl-Hirschman Index",
    "definition": {
      "ko": "시장 집중도를 측정하는 지수(시장점유율 제곱의 합).",
      "en": "An index measuring market concentration (the sum of squared market shares).",
      "ja": "市場集中度を測る指数です（市場シェアの二乗の和）。"
    },
    "definition_ko": "시장 집중도를 측정하는 지수(시장점유율 제곱의 합).",
    "why_it_matters": {
      "ko": "기업결합 전후 HHI와 그 델타(변화폭)가 경쟁당국의 시정조치 요구 여부를 좌우한다.",
      "en": "HHI before and after a merger and its delta (change) determine whether the competition authority demands remedies.",
      "ja": "企業結合前後のHHIとそのデルタ（変化幅）が、競争当局が是正措置を求めるかどうかを左右します。"
    },
    "why_it_matters_ko": "기업결합 전후 HHI와 그 델타(변화폭)가 경쟁당국의 시정조치 요구 여부를 좌우한다.",
    "category": "legal",
    "related": [
      "기업결합신고"
    ],
    "used_in": [
      "antitrust-screening"
    ],
    "owner": "antitrust-agent"
  },
  {
    "key": "Change of Control",
    "ko": "지배구조 변경 (CoC)",
    "en": "Change of Control",
    "definition": {
      "ko": "소유권·경영권이 변경되는 사건. M&A에서는 계약 해지권·기한이익상실·경영진 보상 등 다수 조항의 발동 트리거가 된다.",
      "en": "An event in which ownership or management control changes. In M&A it triggers many clauses, including contract termination rights, events of default, and executive compensation.",
      "ja": "所有権・経営権が変更される事象です。M&Aでは契約解除権、期限の利益喪失、経営陣報酬など多数の条項の発動トリガーになります。"
    },
    "definition_ko": "소유권·경영권이 변경되는 사건. M&A에서는 계약 해지권·기한이익상실·경영진 보상 등 다수 조항의 발동 트리거가 된다.",
    "why_it_matters": {
      "ko": "고객 계약·차입 약정·경영진 보상·인증 승계 네 곳 모두에서 발동하는 단일 최대 M&A 리스크 원인이다.",
      "en": "It is the single largest cause of M&A risk, triggering in all four places: customer contracts, loan covenants, executive compensation, and certification transferability.",
      "ja": "顧客契約、借入契約、経営陣報酬、認証承継の4か所すべてで発動する、単一最大のM&Aリスク要因です。"
    },
    "why_it_matters_ko": "고객 계약·차입 약정·경영진 보상·인증 승계 네 곳 모두에서 발동하는 단일 최대 M&A 리스크 원인이다.",
    "category": "legal",
    "aliases": [
      "CoC"
    ],
    "related": [
      "Golden Parachute",
      "Covenant",
      "Certification Transferability"
    ],
    "used_in": [
      "customer-attrition-risk",
      "debt-and-contingent-liability-simulation"
    ],
    "owner": "brownfield-agent",
    "aliases_localized": {
      "en": [
        "CoC"
      ],
      "ja": [
        "CoC"
      ]
    }
  },
  {
    "key": "NDA",
    "ko": "비밀유지계약",
    "en": "Non-Disclosure Agreement",
    "definition": {
      "ko": "딜 관련 정보의 공개를 제한하는 계약.",
      "en": "An agreement restricting disclosure of deal-related information.",
      "ja": "ディール関連情報の開示を制限する契約です。"
    },
    "definition_ko": "딜 관련 정보의 공개를 제한하는 계약.",
    "why_it_matters": {
      "ko": "DD 자료를 시스템에 적재하는 행위 자체가 NDA 위반인지를 착수 시점에 legal-counsel이 판정해야 한다.",
      "en": "Legal counsel must determine at the outset whether loading DD materials into the system itself violates an NDA.",
      "ja": "DD資料をシステムに取り込む行為自体がNDA違反かどうかを、着手時点で legal-counsel が判定する必要があります。"
    },
    "why_it_matters_ko": "DD 자료를 시스템에 적재하는 행위 자체가 NDA 위반인지를 착수 시점에 legal-counsel이 판정해야 한다.",
    "category": "legal",
    "related": [
      "MNPI"
    ],
    "used_in": [
      "expert-interview"
    ],
    "owner": "legal-counsel"
  },
  {
    "key": "MNPI",
    "ko": "미공개중요정보",
    "en": "Material Non-Public Information",
    "definition": {
      "ko": "공개되지 않은 투자 판단에 중대한 영향을 미치는 정보. 상장사 관련 딜은 대부분 MNPI에 해당한다.",
      "en": "Information not publicly disclosed that materially affects investment decisions. Most deals involving listed companies qualify as MNPI.",
      "ja": "公開されておらず、投資判断に重大な影響を与える情報です。上場企業に関わるディールのほとんどがMNPIに該当します。"
    },
    "definition_ko": "공개되지 않은 투자 판단에 중대한 영향을 미치는 정보. 상장사 관련 딜은 대부분 MNPI에 해당한다.",
    "why_it_matters": {
      "ko": "내부자거래 규제 대상이며, 세션 단위 insider 등록(명부+스코프+로그) 없이는 MCP로 접근할 수 없다.",
      "en": "It is subject to insider trading regulation and cannot be accessed via MCP without session-level insider registration (list, scope, and log).",
      "ja": "インサイダー取引規制の対象であり、セッション単位のインサイダー登録（名簿・スコープ・ログ）なしにはMCPからアクセスできません。"
    },
    "why_it_matters_ko": "내부자거래 규제 대상이며, 세션 단위 insider 등록(명부+스코프+로그) 없이는 MCP로 접근할 수 없다.",
    "category": "legal",
    "related": [
      "Insider List"
    ],
    "used_in": [
      "access-control-review"
    ],
    "owner": "security-engineer"
  },
  {
    "key": "일감 몰아주기",
    "ko": "일감 몰아주기",
    "en": "Improper Benefit Provision to Related Parties",
    "definition": {
      "ko": "공정거래법 제47조가 규제하는, 특수관계인에게 부당한 이익을 제공하는 계열사 간 거래.",
      "en": "Transactions between affiliates that provide improper benefits to related parties, regulated by Article 47 of the Fair Trade Act.",
      "ja": "公正取引法第47条が規制する、特殊関係者に不当な利益を提供する関連会社間取引です。"
    },
    "definition_ko": "공정거래법 제47조가 규제하는, 특수관계인에게 부당한 이익을 제공하는 계열사 간 거래.",
    "why_it_matters": {
      "ko": "계열사 간 거래가 포함된 M&A 안건에서는 그룹 심의 단계에서 자동으로 이 규제 체크가 발동해야 한다.",
      "en": "For M&A proposals involving intra-group transactions, this regulatory check must fire automatically at the group review stage.",
      "ja": "関連会社間取引を含むM&A案件では、グループ審議の段階でこの規制チェックが自動的に発動する必要があります。"
    },
    "why_it_matters_ko": "계열사 간 거래가 포함된 M&A 안건에서는 그룹 심의 단계에서 자동으로 이 규제 체크가 발동해야 한다.",
    "category": "legal",
    "related": [
      "Group IC"
    ],
    "used_in": [
      "intra-group-transaction-compliance"
    ],
    "owner": "group-review-agent"
  },
  {
    "key": "Works Council Consultation",
    "ko": "근로자대표 협의",
    "en": "Works Council Consultation",
    "definition": {
      "ko": "사업 변경(M&A 등) 전 근로자 대표 기구와의 사전 협의를 요구하는 EU의 노동법 요건.",
      "en": "An EU labor-law requirement for prior consultation with employee representative bodies before a business change such as M&A.",
      "ja": "事業変更（M&Aなど）の前に労働者代表機関との事前協議を求めるEUの労働法要件です。"
    },
    "definition_ko": "사업 변경(M&A 등) 전 근로자 대표 기구와의 사전 협의를 요구하는 EU의 노동법 요건.",
    "why_it_matters": {
      "ko": "이 절차를 빠뜨리면 클로징이 지연된다 — 지역 프로파일의 필수 검토 축이다.",
      "en": "Missing this procedure delays closing — it is a mandatory review axis in the region profile.",
      "ja": "この手続きを欠くとクロージングが遅れます。地域プロファイルの必須検討軸です。"
    },
    "why_it_matters_ko": "이 절차를 빠뜨리면 클로징이 지연된다 — 지역 프로파일의 필수 검토 축이다.",
    "category": "legal",
    "related": [
      "Certification Transferability"
    ],
    "used_in": [
      "regulatory-screening"
    ],
    "owner": "region-lead"
  },
  {
    "key": "Certification Transferability",
    "ko": "인증 승계 가능성",
    "en": "Certification Transferability on Change of Control",
    "definition": {
      "ko": "M&A 시 인수 대상이 보유한 인증이 법인 변경 후에도 유지되는지 여부.",
      "en": "Whether certifications held by the target remain valid after a change of legal entity in an M&A.",
      "ja": "M&Aの際に、買収対象が保有する認証が法人変更後も維持されるかどうかです。"
    },
    "definition_ko": "M&A 시 인수 대상이 보유한 인증이 법인 변경 후에도 유지되는지 여부.",
    "why_it_matters": {
      "ko": "“이미 인증을 보유했다”는 밸류에이션 프리미엄의 주요 근거인데, 일부 인증 스킴은 법인 변경 시 재심사 대상이다. 추정 금지 — 스킴 규정 원문을 확인해야 한다.",
      "en": "Holding certifications is a major basis for a valuation premium, but some certification schemes require re-assessment on a change of entity. Never infer — check the scheme's own rules text.",
      "ja": "「すでに認証を保有している」ことはバリュエーション・プレミアムの主要な根拠ですが、一部の認証スキームは法人変更時に再審査の対象になります。推測は禁止であり、スキーム規程の原文を確認する必要があります。"
    },
    "why_it_matters_ko": "“이미 인증을 보유했다”는 밸류에이션 프리미엄의 주요 근거인데, 일부 인증 스킴은 법인 변경 시 재심사 대상이다. 추정 금지 — 스킴 규정 원문을 확인해야 한다.",
    "category": "legal",
    "related": [
      "Change of Control"
    ],
    "used_in": [
      "certification-transferability"
    ],
    "owner": "certification-agent"
  },
  {
    "key": "Run",
    "ko": "실행 (run)",
    "en": "Run",
    "definition": {
      "ko": "타당성 모델을 한 번 실행한 결과. 입력 전체 스냅샷(run_input)과 input_hash를 함께 저장하는 불변 레코드.",
      "en": "The result of one execution of the feasibility model: an immutable record storing the full input snapshot (run_input) together with input_hash.",
      "ja": "実現可能性モデルを1回実行した結果です。入力全体のスナップショット（run_input）と input_hash をともに保存する不変レコードです。"
    },
    "definition_ko": "타당성 모델을 한 번 실행한 결과. 입력 전체 스냅샷(run_input)과 input_hash를 함께 저장하는 불변 레코드.",
    "why_it_matters": {
      "ko": "두 run을 diff하면 어떤 변수가 얼마나 변해서 NPV가 얼마 움직였는지 금액으로 분해할 수 있다 — \"보고서 재작성 없이 데이터 변경이 반영된다\"는 핵심 주장의 실체다.",
      "en": "Diffing two runs decomposes how much each variable changed and how much NPV moved in monetary terms — the substance of the core claim that data changes are reflected without rewriting reports.",
      "ja": "2つの run を diff すると、どの変数がどれだけ変わり NPV がどれだけ動いたかを金額で分解できます。「報告書を書き直さずにデータ変更が反映される」という中核的な主張の実体です。"
    },
    "why_it_matters_ko": "두 run을 diff하면 어떤 변수가 얼마나 변해서 NPV가 얼마 움직였는지 금액으로 분해할 수 있다 — \"보고서 재작성 없이 데이터 변경이 반영된다\"는 핵심 주장의 실체다.",
    "category": "technical",
    "related": [
      "Run Diff",
      "Attribution"
    ],
    "used_in": [
      "run-versioning-and-attribution"
    ],
    "owner": "data-architect"
  },
  {
    "key": "Run Diff",
    "ko": "실행 비교 (run diff)",
    "en": "Run Diff",
    "definition": {
      "ko": "두 run 사이의 입력 변화를 변수별 NPV 기여도(금액)로 분해한 비교 결과.",
      "en": "A comparison result that decomposes input changes between two runs into each variable's NPV contribution (in money).",
      "ja": "2つの run の間の入力変化を、変数別の NPV 寄与度（金額）に分解した比較結果です。"
    },
    "definition_ko": "두 run 사이의 입력 변화를 변수별 NPV 기여도(금액)로 분해한 비교 결과.",
    "why_it_matters": {
      "ko": "순서 의존 잔차는 interaction 항목으로 별도 표기하고 합계를 억지로 맞추지 않는다 — 정직한 귀인분석이 신뢰의 기반이다.",
      "en": "Order-dependent residuals are shown separately as interaction items, and totals are not forced to reconcile — honest attribution is the basis of trust.",
      "ja": "順序依存の残差は interaction 項目として別に表示し、合計を無理に合わせません。正直な帰属分析が信頼の基盤です。"
    },
    "why_it_matters_ko": "순서 의존 잔차는 interaction 항목으로 별도 표기하고 합계를 억지로 맞추지 않는다 — 정직한 귀인분석이 신뢰의 기반이다.",
    "category": "technical",
    "related": [
      "Run",
      "Attribution"
    ],
    "used_in": [
      "run-versioning-and-attribution"
    ],
    "owner": "quant-methodologist"
  },
  {
    "key": "Attribution",
    "ko": "변화 요인 분해",
    "en": "Attribution Analysis",
    "aliases": [
      "귀인분석"
    ],
    "definition": {
      "ko": "NPV 변화를 각 입력 변수의 기여도로 분해하는 분석.",
      "en": "An analysis that decomposes NPV change into the contribution of each input variable.",
      "ja": "NPV の変化を各入力変数の寄与度に分解する分析です。"
    },
    "definition_ko": "NPV 변화를 각 입력 변수의 기여도로 분해하는 분석.",
    "why_it_matters": {
      "ko": "규정 개정 파이프라인·회귀 테스트·IC 재심의 대응까지 이 개념 하나로 연결된다.",
      "en": "One concept connects policy amendment pipelines, regression tests, and IC re-review responses.",
      "ja": "規程改正パイプライン、回帰テスト、IC 再審議への対応まで、この概念1つでつながります。"
    },
    "why_it_matters_ko": "규정 개정 파이프라인·회귀 테스트·IC 재심의 대응까지 이 개념 하나로 연결된다.",
    "category": "technical",
    "related": [
      "Run Diff"
    ],
    "used_in": [
      "run-versioning-and-attribution"
    ],
    "owner": "quant-methodologist",
    "aliases_localized": {
      "en": [
        "Attribution analysis"
      ],
      "ja": [
        "要因分析"
      ]
    }
  },
  {
    "key": "Proxy Chain",
    "ko": "연관 산업 추정(프록시 체인)",
    "en": "Proxy Industry Chain",
    "definition": {
      "ko": "대상 산업 데이터가 없을 때 전방(Tier 1)·전전방(Tier 2) 산업 데이터를 단위 환산해 규모를 추정하는 체계.",
      "en": "A framework for estimating the size of a target industry by unit-converting data from downstream (Tier 1) or further downstream (Tier 2) industries when direct data is unavailable.",
      "ja": "対象産業のデータがないとき、川下（Tier 1）・さらに川下（Tier 2）の産業データを単位換算して規模を推定する枠組みです。"
    },
    "definition_ko": "대상 산업 데이터가 없을 때 전방(Tier 1)·전전방(Tier 2) 산업 데이터를 단위 환산해 규모를 추정하는 체계.",
    "why_it_matters": {
      "ko": "크랭크축 → 선박엔진(BHP) → 선박(CGT)처럼 두 단계를 건너뛰는 게 예외가 아니라 표준인 산업이 있다. 체인 신뢰도 등급이 RAG 데이터 신뢰도 캡으로 직결된다.",
      "en": "Some industries routinely skip two stages, such as crankshaft → marine engine (BHP) → ship (CGT). The chain reliability grade feeds directly into the RAG data-confidence cap.",
      "ja": "クランクシャフト → 舶用エンジン（BHP） → 船舶（CGT）のように、2段階を飛ばすのが例外ではなく標準である産業があります。チェーン信頼度等級が RAG データ信頼度の上限に直結します。"
    },
    "why_it_matters_ko": "크랭크축 → 선박엔진(BHP) → 선박(CGT)처럼 두 단계를 건너뛰는 게 예외가 아니라 표준인 산업이 있다. 체인 신뢰도 등급이 RAG 데이터 신뢰도 캡으로 직결된다.",
    "category": "technical",
    "aliases": [
      "프록시 체인",
      "가치사슬 연계 산업"
    ],
    "related": [
      "Value Chain Linkage",
      "Reliability Grade"
    ],
    "used_in": [
      "proxy-industry-chain",
      "unit-conversion-calibration"
    ],
    "owner": "quant-methodologist",
    "aliases_localized": {
      "en": [
        "Proxy chain",
        "Industries linked to the value chain"
      ],
      "ja": [
        "プロキシチェーン",
        "バリューチェーン関連産業"
      ]
    }
  },
  {
    "key": "Value Chain Linkage",
    "ko": "가치사슬 연관성",
    "en": "Value Chain Linkage",
    "definition": {
      "ko": "전·후방 산업과의 수요 파생·원가 전가력·교섭력·사이클 동조성·수직통합 압력·대체 위협 6축 분석.",
      "en": "A six-axis analysis of demand derivation with upstream and downstream industries: cost pass-through power, bargaining power, cycle co-movement, vertical integration pressure, and substitution threat.",
      "ja": "前後の産業との需要派生・コスト転嫁力・交渉力・サイクル同調性・垂直統合圧力・代替脅威の6軸分析です。"
    },
    "definition_ko": "전·후방 산업과의 수요 파생·원가 전가력·교섭력·사이클 동조성·수직통합 압력·대체 위협 6축 분석.",
    "why_it_matters": {
      "ko": "프록시 체인과 목적이 다르다 — 프록시는 데이터 대체 추정, 연관성은 리스크 평가다. 두 계수를 섞으면 둘 다 틀린다.",
      "en": "Its purpose differs from the proxy chain: the proxy estimates by substituting data, while linkage assesses risk. Mixing the two coefficients makes both wrong.",
      "ja": "プロキシチェーンとは目的が異なります。プロキシはデータの代替推計、連関性はリスク評価です。2つの係数を混ぜると両方とも誤ります。"
    },
    "why_it_matters_ko": "프록시 체인과 목적이 다르다 — 프록시는 데이터 대체 추정, 연관성은 리스크 평가다. 두 계수를 섞으면 둘 다 틀린다.",
    "category": "technical",
    "related": [
      "Proxy Chain"
    ],
    "used_in": [
      "value-chain-linkage-analysis"
    ],
    "owner": "market-intelligence-agent"
  },
  {
    "key": "Value Chain Link Direction",
    "ko": "연결 방향",
    "en": "Value Chain Link Direction",
    "definition": {
      "ko": "연결된 산업이 기준 산업보다 공급하는 쪽(전방이 아니라 상류, upstream)인지 사 가는 쪽(하류, downstream)인지 나타내는 표시. from → to 연결선에 붙는 이름표일 뿐, 영향이 퍼지는 방향도 아니고 따로 있는 사실도 아니다. 연결선의 정체성은 (프로젝트, from, to) 순서쌍이다.",
      "en": "A label indicating whether the linked industry supplies the reference industry (upstream) or buys from it (downstream). It is only a name tag attached to the from → to link; it is neither the direction in which influence spreads nor a separate fact. The identity of a link is the ordered pair (project, from, to).",
      "ja": "連結された産業が基準産業より供給する側（川上、upstream）か、買う側（川下、downstream）かを示す表示です。from → to の連結線に付く名札にすぎず、影響が広がる方向でも、別に存在する事実でもありません。連結線の同一性は（プロジェクト、from、to）の順序対です。"
    },
    "definition_ko": "연결된 산업이 기준 산업보다 공급하는 쪽(전방이 아니라 상류, upstream)인지 사 가는 쪽(하류, downstream)인지 나타내는 표시. from → to 연결선에 붙는 이름표일 뿐, 영향이 퍼지는 방향도 아니고 따로 있는 사실도 아니다. 연결선의 정체성은 (프로젝트, from, to) 순서쌍이다.",
    "why_it_matters": {
      "ko": "방향을 별도 사실로 읽으면 같은 두 산업 사이에 상류 연결과 하류 연결이 따로 있는 것처럼 보인다. 고객 지배권 변경 경로의 direction 필드(값 customer·supplier)는 이 용어와 무관한 다른 필드다.",
      "en": "Reading direction as a separate fact makes it look as if the same two industries have separate upstream and downstream links. The direction field (values customer and supplier) on the customer-control change path is a different field unrelated to this term.",
      "ja": "方向を別の事実として読むと、同じ2産業の間に川上連結と川下連結が別々にあるかのように見えます。顧客支配権変更経路の direction フィールド（値 customer・supplier）は、この用語と無関係の別フィールドです。"
    },
    "why_it_matters_ko": "방향을 별도 사실로 읽으면 같은 두 산업 사이에 상류 연결과 하류 연결이 따로 있는 것처럼 보인다. 고객 지배권 변경 경로의 direction 필드(값 customer·supplier)는 이 용어와 무관한 다른 필드다.",
    "category": "technical",
    "aliases": [
      "방향",
      "연결 방향",
      "link direction"
    ],
    "related": [
      "Value Chain Linkage",
      "Proxy Chain"
    ],
    "used_in": [
      "value-chain-linkage-analysis"
    ],
    "owner": "market-intelligence-agent",
    "source": "docs/designs/2026-12-09-value-chain-link-supersede-design.md; docs/adr/0210-value-chain-link-supersede.md (verified 2026-12-09, maintainer market-intelligence-agent)",
    "aliases_localized": {
      "en": [
        "Direction",
        "Link direction",
        "link direction"
      ],
      "ja": [
        "方向",
        "連結方向",
        "連結方向"
      ]
    }
  },
  {
    "key": "RAG Dimension",
    "ko": "RAG 판정 차원",
    "en": "RAG Dimension",
    "definition": {
      "ko": "재무성·시장·데이터 신뢰도·규제인허가·기술실행·리스크 6개 차원과 종합 등급.",
      "en": "Six dimensions — financial, market, data confidence, regulatory and permits, technical execution, and risk — plus the overall grade.",
      "ja": "財務性・市場・データ信頼度・規制許認可・技術実行・リスクの6次元と総合等級です。"
    },
    "definition_ko": "재무성·시장·데이터 신뢰도·규제인허가·기술실행·리스크 6개 차원과 종합 등급.",
    "why_it_matters": {
      "ko": "가중평균이 아니라 규칙 기반이며, 데이터 신뢰도가 종합 등급의 상한을 캡한다 — 이게 이 체계에서 가장 중요한 규칙이다.",
      "en": "It is rule-based, not a weighted average, and data confidence caps the overall grade — the most important rule in this system.",
      "ja": "加重平均ではなくルールベースであり、データ信頼度が総合等級の上限を定めます。この体系で最も重要な規則です。"
    },
    "why_it_matters_ko": "가중평균이 아니라 규칙 기반이며, 데이터 신뢰도가 종합 등급의 상한을 캡한다 — 이게 이 체계에서 가장 중요한 규칙이다.",
    "category": "technical",
    "aliases": [
      "RAG",
      "Red-Amber-Green",
      "RAG 종합 등급",
      "RAG 등급"
    ],
    "related": [
      "Reliability Grade",
      "Data Confidence U Grade",
      "Hysteresis"
    ],
    "used_in": [
      "rag-scoring-framework"
    ],
    "owner": "process-governance-manager",
    "aliases_localized": {
      "en": [
        "RAG",
        "Red-Amber-Green",
        "Overall RAG grade",
        "RAG grade"
      ],
      "ja": [
        "RAG",
        "Red-Amber-Green",
        "RAG総合等級",
        "RAG等級"
      ]
    }
  },
  {
    "key": "Reliability Grade",
    "ko": "체인 신뢰도 등급",
    "en": "Chain Reliability Grade",
    "definition": {
      "ko": "프록시 체인의 각 홉 오차를 종합한 A/B/C 등급.",
      "en": "An A/B/C grade combining the error of each hop in the proxy chain.",
      "ja": "プロキシチェーンの各ホップの誤差を総合した A/B/C 等級です。"
    },
    "definition_ko": "프록시 체인의 각 홉 오차를 종합한 A/B/C 등급.",
    "why_it_matters": {
      "ko": "B등급이면 종합 등급이 최대 Amber로 캡되고, C등급이면 \"판단 보류\"로 표기된다. 2홉 프록시로 추정한 시장에 재무만 보고 Green을 줄 수 없다.",
      "en": "Grade B caps the overall grade at Amber, and grade C is marked as judgement deferred. A market estimated through a two-hop proxy cannot receive Green on financials alone.",
      "ja": "B等級なら総合等級は最大 Amber に制限され、C等級は「判断留保」と表示されます。2ホップのプロキシで推定した市場に、財務だけを見て Green を付けることはできません。"
    },
    "why_it_matters_ko": "B등급이면 종합 등급이 최대 Amber로 캡되고, C등급이면 \"판단 보류\"로 표기된다. 2홉 프록시로 추정한 시장에 재무만 보고 Green을 줄 수 없다.",
    "category": "technical",
    "related": [
      "Proxy Chain",
      "RAG Dimension"
    ],
    "used_in": [
      "proxy-industry-chain"
    ],
    "owner": "quant-methodologist"
  },
  {
    "key": "Hysteresis",
    "ko": "등급 완충 규칙(히스테리시스)",
    "en": "Hysteresis",
    "aliases": [
      "히스테리시스",
      "승격·강등 임계 분리"
    ],
    "definition": {
      "ko": "등급 승격과 강등의 임계값을 다르게 설정해(승격이 더 엄격) 경계에서 등급이 매일 바뀌는 것을 막는 규칙.",
      "en": "A rule that sets different thresholds for grade promotion and demotion (promotion is stricter) to prevent grades from flipping daily at a boundary.",
      "ja": "等級の昇格と降格に異なる閾値を設け（昇格の方が厳しい）、境界で等級が毎日変わるのを防ぐ規則です。"
    },
    "definition_ko": "등급 승격과 강등의 임계값을 다르게 설정해(승격이 더 엄격) 경계에서 등급이 매일 바뀌는 것을 막는 규칙.",
    "why_it_matters": {
      "ko": "경계에서 등급이 자주 바뀌면 아무도 신호를 신뢰하지 않는다. 최소 유지 기간과 함께 적용된다.",
      "en": "If grades flip frequently at a boundary, nobody trusts the signal. It applies together with a minimum hold period.",
      "ja": "境界で等級が頻繁に変わると、誰もシグナルを信頼しなくなります。最低維持期間とともに適用されます。"
    },
    "why_it_matters_ko": "경계에서 등급이 자주 바뀌면 아무도 신호를 신뢰하지 않는다. 최소 유지 기간과 함께 적용된다.",
    "category": "technical",
    "related": [
      "RAG Dimension"
    ],
    "used_in": [
      "rag-scoring-framework"
    ],
    "owner": "process-governance-manager",
    "aliases_localized": {
      "en": [
        "Hysteresis",
        "Separate promotion and demotion thresholds"
      ],
      "ja": [
        "ヒステリシス",
        "昇格・降格の閾値分離"
      ]
    }
  },
  {
    "key": "Project Policy Pin",
    "ko": "프로젝트 규정 버전 고정",
    "en": "Project Policy Pin",
    "definition": {
      "ko": "프로젝트를 착수 시점의 규정 버전에 고정하는 메커니즘.",
      "en": "A mechanism that pins a project to the policy version in force at its start.",
      "ja": "プロジェクトを着手時点の規程バージョンに固定する仕組みです。"
    },
    "definition_ko": "프로젝트를 착수 시점의 규정 버전에 고정하는 메커니즘.",
    "why_it_matters": {
      "ko": "이게 없으면 규정이 바뀐 날 아침 어제 Green이던 프로젝트가 이유 없이 Red가 된다. 그룹 투자심의위원회도 원칙적으로 이 pin된 버전으로 심의한다.",
      "en": "Without it, a project that was Green yesterday turns Red overnight for no reason on the morning a policy changes. Group IC in principle also reviews against this pinned version.",
      "ja": "これがなければ、規程が変わった日の朝に、昨日 Green だったプロジェクトが理由なく Red になります。グループ投資委員会も原則としてこの pin されたバージョンで審議します。"
    },
    "why_it_matters_ko": "이게 없으면 규정이 바뀐 날 아침 어제 Green이던 프로젝트가 이유 없이 Red가 된다. 그룹 투자심의위원회도 원칙적으로 이 pin된 버전으로 심의한다.",
    "category": "technical",
    "related": [
      "Policy Change Pipeline"
    ],
    "used_in": [
      "policy-change-impact-analysis"
    ],
    "owner": "process-governance-manager"
  },
  {
    "key": "References Override",
    "ko": "참조·덮어쓰기 방식",
    "en": "References + Override Model",
    "aliases": [
      "참조·오버라이드 모델",
      "참조 오버라이드"
    ],
    "definition": {
      "ko": "공통 절차를 복사하지 않고 참조(references) + 차분(overrides)만 선언하는 절차 관리 방식. safety_os의 워크플로우 참조 스펙에서 차용.",
      "en": "A procedure-management approach that declares only a reference (references) and a diff (overrides) instead of copying a shared procedure. Borrowed from the safety_os workflow reference spec.",
      "ja": "共通手順を複製せず、参照（references）と差分（overrides）だけを宣言する手順管理の方式です。safety_os のワークフロー参照仕様から借用しました。"
    },
    "definition_ko": "공통 절차를 복사하지 않고 참조(references) + 차분(overrides)만 선언하는 절차 관리 방식. safety_os의 워크플로우 참조 스펙에서 차용.",
    "why_it_matters": {
      "ko": "그룹 규정이 바뀌면 모든 각사·지역 절차가 자동으로 따라간다 — 복사본이 생기면 이 성질이 깨지므로 감사가 복사본을 차단한다.",
      "en": "When group rules change, every company and regional procedure follows automatically. Copies would break this property, so the audit blocks copies.",
      "ja": "グループ規程が変われば、すべての各社・地域手順が自動的に追随します。複製が生じるとこの性質が壊れるため、監査が複製を遮断します。"
    },
    "why_it_matters_ko": "그룹 규정이 바뀌면 모든 각사·지역 절차가 자동으로 따라간다 — 복사본이 생기면 이 성질이 깨지므로 감사가 복사본을 차단한다.",
    "category": "technical",
    "related": [
      "Project Policy Pin"
    ],
    "used_in": [
      "procedure-reference-override"
    ],
    "owner": "process-governance-manager",
    "aliases_localized": {
      "en": [
        "Reference and override model",
        "Reference override"
      ],
      "ja": [
        "参照・オーバーライドモデル",
        "参照オーバーライド"
      ]
    }
  },
  {
    "key": "Assumed",
    "ko": "추정값 (assumed)",
    "en": "Assumed",
    "definition": {
      "ko": "가정 레지스트리의 값 종류 중 사람의 판단으로 추정한 값. rationale 필드가 NOT NULL 제약이다.",
      "en": "An assumption-registry value kind estimated from human judgement. Its rationale field has a NOT NULL constraint.",
      "ja": "仮定レジストリの値の種類のうち、人の判断で推定した値です。rationale フィールドに NOT NULL 制約があります。"
    },
    "definition_ko": "가정 레지스트리의 값 종류 중 사람의 판단으로 추정한 값. rationale 필드가 NOT NULL 제약이다.",
    "why_it_matters": {
      "ko": "근거 없는 숫자가 보고서에 들어가는 것을 스키마 레벨에서 차단하는 장치다.",
      "en": "It is the mechanism that blocks unsupported numbers from entering reports at the schema level.",
      "ja": "根拠のない数字が報告書に入るのをスキーマレベルで防ぐ仕組みです。"
    },
    "why_it_matters_ko": "근거 없는 숫자가 보고서에 들어가는 것을 스키마 레벨에서 차단하는 장치다.",
    "category": "technical",
    "related": [
      "Assumption Kind"
    ],
    "used_in": [
      "assumption-audit"
    ],
    "owner": "risk-officer"
  },
  {
    "key": "Staleness Gate",
    "ko": "데이터 기한 점검",
    "en": "Staleness Gate",
    "aliases": [
      "신선도 게이트",
      "기한 점검"
    ],
    "definition": {
      "ko": "as_of + ttl_days를 초과한 live 데이터가 하나라도 있으면 보고서 최종화를 차단하는 규칙.",
      "en": "A rule that blocks report finalization if any live data exceeds as_of + ttl_days.",
      "ja": "as_of + ttl_days を超えた live データが1つでもあれば、報告書の最終化を遮断する規則です。"
    },
    "definition_ko": "as_of + ttl_days를 초과한 live 데이터가 하나라도 있으면 보고서 최종화를 차단하는 규칙.",
    "why_it_matters": {
      "ko": "“데이터가 바뀌면 보고서가 다시 쓰여야 한다”는 문제의 실제 해결 장치다.",
      "en": "It is the practical mechanism solving the problem that reports must be rewritten when data changes.",
      "ja": "「データが変われば報告書を書き直さなければならない」という問題の実際の解決装置です。"
    },
    "why_it_matters_ko": "“데이터가 바뀌면 보고서가 다시 쓰여야 한다”는 문제의 실제 해결 장치다.",
    "category": "technical",
    "related": [
      "Run"
    ],
    "used_in": [
      "data-freshness-and-revision-control"
    ],
    "owner": "data-architect",
    "aliases_localized": {
      "en": [
        "Freshness gate",
        "Deadline check"
      ],
      "ja": [
        "鮮度ゲート",
        "期限確認"
      ]
    }
  },
  {
    "key": "Data Confidence U Grade",
    "ko": "데이터 신뢰도 U 등급(미확인)",
    "en": "Data Confidence U Grade",
    "aliases": [
      "U 등급",
      "신뢰도 U",
      "데이터 신뢰도 U",
      "미확인 등급",
      "grade U",
      "unknown grade"
    ],
    "definition": {
      "ko": "시장 규모 산정에서 그 산업에 기록된 프록시 체인이 없고 출처도 직접 데이터(frozen-research)가 아닐 때 붙는 '알 수 없음(unknown)' 등급. A·B·C처럼 측정한 약한 근거가 아니라 근거를 아직 모른다는 뜻이다.",
      "en": "An unknown grade attached in market sizing when no proxy chain is recorded for the industry and the source is not direct data (frozen-research). It does not mean weak measured evidence like A/B/C; it means the evidence is not yet known.",
      "ja": "市場規模算定で、その産業に記録されたプロキシチェーンがなく、出典も直接データ（frozen-research）でないときに付く「不明（unknown）」等級です。A・B・Cのように測定した弱い根拠ではなく、根拠をまだ知らないという意味です。"
    },
    "definition_ko": "시장 규모 산정에서 그 산업에 기록된 프록시 체인이 없고 출처도 직접 데이터(frozen-research)가 아닐 때 붙는 '알 수 없음(unknown)' 등급. A·B·C처럼 측정한 약한 근거가 아니라 근거를 아직 모른다는 뜻이다.",
    "why_it_matters": {
      "ko": "예전에는 이런 경우 기본값 B가 붙어 근거 없는 숫자가 중간 등급으로 보였다. 이제 U는 종합 등급(RAG)을 최대 Amber로 묶고 Green이 될 수 없게 한다(경계",
      "en": "Previously such cases received a default B, making unsupported numbers look mid-grade. U now caps the overall RAG grade at Amber and prevents Green (boundary #4). Already-stored grades are not recomputed; the rule applies from the next market sizing, and existing rows that were default B are marked legacy_default.",
      "ja": "以前はこの場合に既定値 B が付き、根拠のない数字が中程度の等級に見えていました。現在 U は総合等級（RAG）を最大 Amber に制限し、Green になれないようにします（境界 #4）。既に保存された等級は再計算せず、次の市場規模算定から適用され、既定値 B だった既存行には legacy_default の表示が付きます。"
    },
    "why_it_matters_ko": "예전에는 이런 경우 기본값 B가 붙어 근거 없는 숫자가 중간 등급으로 보였다. 이제 U는 종합 등급(RAG)을 최대 Amber로 묶고 Green이 될 수 없게 한다(경계",
    "category": "technical",
    "source": "ADR-0187 D1; db/migrations/0180_data_confidence_unknown_grade.sql",
    "related": [
      "Reliability Grade",
      "Proxy Chain",
      "RAG Dimension",
      "Overall Grade"
    ],
    "used_in": [
      "rag-scoring-framework",
      "proxy-industry-chain"
    ],
    "owner": "process-governance-manager",
    "aliases_localized": {
      "en": [
        "U grade",
        "Confidence U",
        "Data confidence U",
        "Unverified grade",
        "grade U",
        "unknown grade"
      ],
      "ja": [
        "U等級",
        "信頼度U",
        "データ信頼度U",
        "未確認等級",
        "U等級",
        "不明等級"
      ]
    }
  },
  {
    "key": "Cross-Validation Matrix",
    "ko": "교차 검토 배정표(교차검증 매트릭스)",
    "en": "Cross-Validation Matrix",
    "aliases": [
      "교차검증 매트릭스",
      "교차 검토 매트릭스",
      "리뷰 매트릭스",
      "review matrix"
    ],
    "definition": {
      "ko": "산출물 종류와 작성 영역(기능·기술·산업·지역)마다 AI 2차 검토를 누가 맡는지 정해 둔 표. 작성자와 다른 영역의 검토자만 2차 검토로 인정한다. 같은 영역이거나 표에 없으면 기본 검토자로 넘기고 '대체 검토자 사용(fallback_used)'으로 표시한다.",
      "en": "A table defining who performs AI second review for each artifact type and authoring domain (functional, technical, industry, region). Only a reviewer from a different domain than the author is accepted as second review. If the domain is the same or missing from the table, it goes to the default reviewer and is marked fallback_used. It is different from the six mandatory Brown Field cross-checks or company filing cross-validation.",
      "ja": "成果物の種類と作成領域（機能・技術・産業・地域）ごとに、AI 第2レビューを誰が担当するかを定めた表です。作成者と異なる領域のレビュー者だけを第2レビューとして認めます。同じ領域か表にない場合は既定レビュー者に回し、代替レビュー者使用（fallback_used）と表示します。ブラウンフィールドの必須相互検証6種類や企業開示の相互検証とは別の概念です。"
    },
    "definition_ko": "산출물 종류와 작성 영역(기능·기술·산업·지역)마다 AI 2차 검토를 누가 맡는지 정해 둔 표. 작성자와 다른 영역의 검토자만 2차 검토로 인정한다. 같은 영역이거나 표에 없으면 기본 검토자로 넘기고 '대체 검토자 사용(fallback_used)'으로 표시한다.",
    "why_it_matters": {
      "ko": "AI가 AI 결과를 검토하면 같은 맹점을 공유해 오류가 함께 통과한다. 검토자 선정을 코드가 아닌 한 파일(process/cross-validation-matrix.yaml)에 두어 누락과 어긋남을 검사로 잡는다. 이 표는 검토 담당만 정하며, 사람 검토 화면(확인함·확인 못 함·판단 필요)과 게이트 승인은 그대로다. 브라운필드 필수 교차검증 6종이나 기업 공시 교차검증과는 다른 개념이다.",
      "en": "When AI reviews AI output, shared blind spots let errors pass together. Reviewer assignment lives in one file (process/cross-validation-matrix.yaml) rather than code so omissions and mismatches are caught by checks. This table only assigns reviewers; the human review screen (confirmed, could not confirm, needs judgement) and gate approval remain unchanged.",
      "ja": "AI が AI の結果をレビューすると同じ盲点を共有し、誤りが一緒に通ります。レビュー者選定をコードではなく1つのファイル（process/cross-validation-matrix.yaml）に置くことで、漏れや食い違いを検査で捉えます。この表はレビュー担当だけを定め、人のレビュー画面（確認済み・確認不可・判断必要）とゲート承認はそのままです。"
    },
    "why_it_matters_ko": "AI가 AI 결과를 검토하면 같은 맹점을 공유해 오류가 함께 통과한다. 검토자 선정을 코드가 아닌 한 파일(process/cross-validation-matrix.yaml)에 두어 누락과 어긋남을 검사로 잡는다. 이 표는 검토 담당만 정하며, 사람 검토 화면(확인함·확인 못 함·판단 필요)과 게이트 승인은 그대로다. 브라운필드 필수 교차검증 6종이나 기업 공시 교차검증과는 다른 개념이다.",
    "category": "technical",
    "source": "process/cross-validation-matrix.yaml v1.1.0; ADR-0187 D3, D3'",
    "related": [
      "Stage Gate",
      "Entity IC"
    ],
    "used_in": [
      "stage-gate-governance"
    ],
    "owner": "process-governance-manager",
    "aliases_localized": {
      "en": [
        "Cross-validation matrix",
        "Cross-review matrix",
        "Review matrix",
        "review matrix"
      ],
      "ja": [
        "相互検証マトリクス",
        "相互レビューマトリクス",
        "レビューマトリクス",
        "レビューマトリクス"
      ]
    }
  },
  {
    "key": "S1 Source-Domain Registry",
    "ko": "S1 출처 도메인 레지스트리",
    "en": "S1 Source-Domain Registry",
    "aliases": [
      "출처 도메인 레지스트리",
      "신뢰 도메인 레지스트리",
      "trusted source-domain registry",
      "s1_source_domain"
    ],
    "definition": {
      "ko": "S1 시장 분석의 웹 검색에서 '신뢰 출처'로 분류해 질의 타깃·랭킹 가점·Playwright 마지막 수단 도메인으로 쓰는 목록. 정부·공공, 재무공시(financial_disclosure), 연구소, 증권사 리서치, 산업협회, 시장조사, 무역언론, 일반 웹 8개 범주로 나뉘고, 관리자 콘솔에서 추가·수정·비활성화한다(마이그레이션 0223의 s1_source_domain 테이블, 배포 JSON 시드 101건).",
      "en": "The list S1 market analysis web search classifies as trusted sources for query targets, ranking boosts, and last-resort Playwright domains. It has eight categories — government/public, financial disclosure, research institutes, securities research, industry associations, market research, trade press, and general web — and is added to, edited, and deactivated from the admin console (s1_source_domain table from migration 0223, 101 shipped JSON seeds).",
      "ja": "S1市場分析のWeb検索で「信頼できる出典」と分類し、クエリ対象・ランキング加点・Playwrightの最終手段ドメインとして使う一覧です。政府・公共、財務開示（financial_disclosure）、研究所、証券会社リサーチ、業界団体、市場調査、貿易報道、一般Webの8カテゴリに分かれ、管理コンソールで追加・編集・無効化します（マイグレーション0223の s1_source_domain テーブル、配布JSONシード101件）。"
    },
    "definition_ko": "S1 시장 분석의 웹 검색에서 '신뢰 출처'로 분류해 질의 타깃·랭킹 가점·Playwright 마지막 수단 도메인으로 쓰는 목록. 정부·공공, 재무공시(financial_disclosure), 연구소, 증권사 리서치, 산업협회, 시장조사, 무역언론, 일반 웹 8개 범주로 나뉘고, 관리자 콘솔에서 추가·수정·비활성화한다(마이그레이션 0223의 s1_source_domain 테이블, 배포 JSON 시드 101건).",
    "why_it_matters": {
      "ko": "이 레지스트리는 힌트이지 배제 필터가 아니다 — 등재되지 않은 출처의 결과도 그대로 유효하고 마지막 라운드는 광역 웹으로 폴백한다. 등재 여부를 출처 통제 수단으로 착각하면 좋은 출처를 스스로 버리게 된다. 폐기는 삭제가 아니라 비활성화라 이력이 남고, 테이블이 없거나 완전히 비어 있으면 배포 JSON이, 행은 있는데 전부 비활성이면 빈 목록이 런타임에 쓰인다. 관리자 라우트·화면은 MCP에 노출되지 않는다.",
      "en": "This registry is a hint, not an exclusion filter: results from unlisted sources remain valid and the last round falls back to broad web. Treating registry membership as source control makes you discard good sources. Retirement is deactivation, not deletion, so history remains; if the table is missing or empty the shipped JSON is used, and if rows exist but are all inactive an empty list is used at runtime. Admin routes and screens are not exposed via MCP.",
      "ja": "このレジストリはヒントであり、排除フィルタではありません。登録のない出典の結果もそのまま有効で、最終ラウンドは広域Webにフォールバックします。登録の有無を出典統制の手段と勘違いすると、良い出典を自ら捨ててしまいます。廃棄は削除ではなく無効化なので履歴が残り、テーブルがないか完全に空なら配布JSONが、行はあるがすべて無効なら空の一覧が実行時に使われます。管理ルート・画面は MCP に公開されません。"
    },
    "why_it_matters_ko": "이 레지스트리는 힌트이지 배제 필터가 아니다 — 등재되지 않은 출처의 결과도 그대로 유효하고 마지막 라운드는 광역 웹으로 폴백한다. 등재 여부를 출처 통제 수단으로 착각하면 좋은 출처를 스스로 버리게 된다. 폐기는 삭제가 아니라 비활성화라 이력이 남고, 테이블이 없거나 완전히 비어 있으면 배포 JSON이, 행은 있는데 전부 비활성이면 빈 목록이 런타임에 쓰인다. 관리자 라우트·화면은 MCP에 노출되지 않는다.",
    "category": "technical",
    "source": "ADR-0225; db/migrations/0223_s1_source_domains.sql; app/web-next/lib/s1-source-domains.json",
    "related": [
      "Assisted Search",
      "Search Diagnostics",
      "Data-Source Acquisition",
      "External Reference"
    ],
    "used_in": [
      "market-data-pipeline",
      "systematic-market-sizing"
    ],
    "owner": "market-intelligence-agent",
    "aliases_localized": {
      "en": [
        "Source-domain registry",
        "Trusted domain registry",
        "trusted source-domain registry",
        "s1_source_domain"
      ],
      "ja": [
        "出典ドメインレジストリ",
        "信頼ドメインレジストリ",
        "信頼できる出典ドメインのレジストリ",
        "s1_source_domain"
      ]
    }
  },
  {
    "key": "Assisted Search",
    "ko": "검색 보조",
    "en": "Assisted Search",
    "aliases": [
      "사용자 보조 출처 확보",
      "assisted acquisition",
      "search-assist",
      "출처 직접 찾기"
    ],
    "definition": {
      "ko": "S1 분석이 data_source_required로 멈췄을 때 분석가가 화면에서 URL을 제출해 공개 페이지·PDF를 추출하거나 키워드(최대 3개, 각 120자)로 다시 검색해 후보·인용 검증 결과를 받는 기능. 결과는 빈 외부 참조 폼 필드만 미리 채우고 자동 저장·자동 재분석은 하지 않는다.",
      "en": "A feature for when an S1 analysis stops with data_source_required: an analyst submits a URL on screen to extract a public page or PDF, or searches again with up to three keywords (120 characters each), and receives candidates and citation verification results. Results only prefill empty external-reference form fields; they never auto-save or auto-reanalyze.",
      "ja": "S1分析が data_source_required で止まったとき、分析者が画面からURLを提出して公開ページやPDFを抽出し、またはキーワード（最大3個、各120文字）で再検索して候補・引用検証結果を受け取る機能です。結果は空の外部参照フォームの項目を先に埋めるだけで、自動保存・自動再分析はしません。"
    },
    "definition_ko": "S1 분석이 data_source_required로 멈췄을 때 분석가가 화면에서 URL을 제출해 공개 페이지·PDF를 추출하거나 키워드(최대 3개, 각 120자)로 다시 검색해 후보·인용 검증 결과를 받는 기능. 결과는 빈 외부 참조 폼 필드만 미리 채우고 자동 저장·자동 재분석은 하지 않는다.",
    "why_it_matters": {
      "ko": "게이트를 우회하는 지름길이 아니라, 게이트가 요구하는 근거를 사람이 더 빨리 찾도록 돕는 통로다. 기록과 재분석은 기존 외부 참조 등록·재분석 경로로 사람이 직접 하고, 제출한 원문 URL·키워드는 감사에 건수와 짧은 해시로만 남는다. 요청은 사용자별 분당 10회로 제한된다.",
      "en": "It is not a shortcut around the gate but a channel that helps a person find the evidence the gate requires faster. Recording and reanalysis are done directly by the person through the existing external-reference registration and reanalysis paths, and submitted source URLs and keywords are logged in audit only as counts and short hashes. Requests are limited to 10 per minute per user.",
      "ja": "ゲートを迂回する近道ではなく、ゲートが求める根拠を人がより早く見つけるための通路です。記録と再分析は既存の外部参照登録・再分析経路で人が直接行い、提出した原文URL・キーワードは監査に件数と短いハッシュだけを残します。リクエストは利用者ごとに毎分10回に制限されます。"
    },
    "why_it_matters_ko": "게이트를 우회하는 지름길이 아니라, 게이트가 요구하는 근거를 사람이 더 빨리 찾도록 돕는 통로다. 기록과 재분석은 기존 외부 참조 등록·재분석 경로로 사람이 직접 하고, 제출한 원문 URL·키워드는 감사에 건수와 짧은 해시로만 남는다. 요청은 사용자별 분당 10회로 제한된다.",
    "category": "technical",
    "source": "ADR-0223 D-9; app/web-next/components/stages/market/SearchAssistSection.tsx",
    "related": [
      "Search Diagnostics",
      "External Reference",
      "S1 Source-Domain Registry"
    ],
    "used_in": [
      "market-data-pipeline"
    ],
    "owner": "market-intelligence-agent",
    "aliases_localized": {
      "en": [
        "User-assisted source acquisition",
        "assisted acquisition",
        "search-assist",
        "Find sources directly"
      ],
      "ja": [
        "ユーザー支援による出典確保",
        "支援による取得",
        "検索支援",
        "出典を直接探す"
      ]
    }
  },
  {
    "key": "Search Diagnostics",
    "ko": "검색 진단",
    "en": "Search Diagnostics",
    "aliases": [
      "검색 진단 패널",
      "search diagnostics panel",
      "search_diagnostics"
    ],
    "definition": {
      "ko": "S1 검색 실행 1회의 라운드·질의·제공자 상태·건너뛴 후보와 사유·후보 URL·발행처/범주/신뢰 계층·출처 계보·합계를 보여 주는 스크럽된 진단 뷰. 최신 data_source_required 실패 행의 detail_json.search에서 파생되고, 그런 실패가 없으면 null이다.",
      "en": "A scrubbed diagnostic view showing one S1 search run's rounds, queries, provider status, skipped candidates and reasons, candidate URLs, publisher/category/trust tier, source lineage, and totals. It is derived from detail_json.search of the latest data_source_required failure row, and is null if there is no such failure.",
      "ja": "S1検索実行1回分のラウンド・クエリ・提供者状態・スキップした候補と理由・候補URL・発行元/カテゴリ/信頼階層・出典系譜・合計を示す、スクラブされた診断ビューです。最新の data_source_required 失敗行の detail_json.search から派生し、そのような失敗がなければ null です。"
    },
    "definition_ko": "S1 검색 실행 1회의 라운드·질의·제공자 상태·건너뛴 후보와 사유·후보 URL·발행처/범주/신뢰 계층·출처 계보·합계를 보여 주는 스크럽된 진단 뷰. 최신 data_source_required 실패 행의 detail_json.search에서 파생되고, 그런 실패가 없으면 null이다.",
    "why_it_matters": {
      "ko": "자료를 못 찾은 이유를 사람이 확인할 수 없으면 게이트 실패는 그냥 막힌 벽이다. 진단은 검색이 실제로 무엇을 했는지 보여 주되 가져온 본문·키·비밀·원문 쿼리는 노출하지 않고 URL 추적 파라미터도 제거한다. 분석 화면과 /flows Ledger가 같은 패널을 공유한다.",
      "en": "If a person cannot see why material was not found, gate failure is just a blank wall. Diagnostics show what the search actually did but do not expose fetched bodies, keys, secrets, or raw queries, and strip URL tracking parameters. The analysis screen and /flows Ledger share the same panel.",
      "ja": "資料を見つけられなかった理由を人が確認できなければ、ゲート失敗はただの壁です。診断は検索が実際に何をしたかを示しつつ、取得した本文・キー・秘密情報・原文クエリは公開せず、URLの追跡パラメータも除去します。分析画面と /flows Ledger が同じパネルを共有します。"
    },
    "why_it_matters_ko": "자료를 못 찾은 이유를 사람이 확인할 수 없으면 게이트 실패는 그냥 막힌 벽이다. 진단은 검색이 실제로 무엇을 했는지 보여 주되 가져온 본문·키·비밀·원문 쿼리는 노출하지 않고 URL 추적 파라미터도 제거한다. 분석 화면과 /flows Ledger가 같은 패널을 공유한다.",
    "category": "technical",
    "source": "ADR-0223 D-9/D-10/D-17; app/web-next/lib/s1-search-diagnostics.ts",
    "related": [
      "Assisted Search",
      "Data-Source Acquisition",
      "S1 Source-Domain Registry"
    ],
    "used_in": [
      "market-data-pipeline"
    ],
    "owner": "market-intelligence-agent",
    "aliases_localized": {
      "en": [
        "Search diagnostics panel",
        "search diagnostics panel",
        "search_diagnostics"
      ],
      "ja": [
        "検索診断パネル",
        "検索診断パネル",
        "search_diagnostics"
      ]
    }
  },
  {
    "key": "Data-Source Acquisition",
    "ko": "데이터 출처 검색·확보",
    "en": "Data-Source Acquisition",
    "aliases": [
      "출처 확보 활동",
      "데이터 소스 검색",
      "data-source-acquisition activity"
    ],
    "definition": {
      "ko": "S1 시장 분석에서 외부 근거를 찾아 확보하는 활동 전체 — 시장별 로케일 라우팅, 기준연도를 변수로 둔 결정론 질의 템플릿과 숫자를 만들지 않는 LLM 질의 확장, 최대 3라운드 재검색, 전체 문서·표·PDF 추출과 인용 검증, 인용 추적(원출처 확인), 사용자 보조 확보. flow.spec의 S1 data-source-acquisition 활동이며 프롬프트 3종(질의 확장·발췌 추출·인용 원출처 검증)이 이 활동에 묶인다.",
      "en": "The entire activity of finding and securing external evidence in S1 market analysis: market-specific locale routing, deterministic query templates with base year as a variable, LLM query expansion that produces no numbers, up to three rounds of re-search, full document/table/PDF extraction with citation verification, citation tracing (confirming the original source), and user-assisted acquisition. It is the S1 data-source-acquisition activity in flow.spec, tied to three prompts (query expansion, excerpt extraction, citation source verification).",
      "ja": "S1市場分析で外部根拠を見つけて確保する活動全体です。市場別ロケールルーティング、基準年を変数に置く決定論的クエリテンプレートと数字を作らないLLMクエリ拡張、最大3ラウンドの再検索、文書・表・PDF全体の抽出と引用検証、引用追跡（原出典の確認）、利用者補助による確保を含みます。flow.spec の S1 data-source-acquisition 活動であり、3種のプロンプト（クエリ拡張・抜粋抽出・引用原出典検証）が結びつきます。"
    },
    "definition_ko": "S1 시장 분석에서 외부 근거를 찾아 확보하는 활동 전체 — 시장별 로케일 라우팅, 기준연도를 변수로 둔 결정론 질의 템플릿과 숫자를 만들지 않는 LLM 질의 확장, 최대 3라운드 재검색, 전체 문서·표·PDF 추출과 인용 검증, 인용 추적(원출처 확인), 사용자 보조 확보. flow.spec의 S1 data-source-acquisition 활동이며 프롬프트 3종(질의 확장·발췌 추출·인용 원출처 검증)이 이 활동에 묶인다.",
    "why_it_matters": {
      "ko": "S1은 검증된 외부 근거 없이는 버전을 저장하지 않으므로(ADR-0219), 근거를 찾고 증명하는 계층이 파이프라인의 일부가 되었다. 이 활동은 필수 산출물이 아닌 비차단 출력이지만, 실제 LLM 토큰·비용과 실패 원인이 /flows에서 이 활동·목적 기준으로 집계된다 — 관측되지 않는 비용은 통제되지 않는다.",
      "en": "Because S1 does not save a version without verified external evidence (ADR-0219), a layer that finds and proves evidence became part of the pipeline. The activity is a non-blocking output rather than a required artifact, but actual LLM tokens, cost, and failure causes are aggregated in /flows by this activity and purpose — unobserved cost is uncontrolled.",
      "ja": "S1は検証された外部根拠なしにはバージョンを保存しないため（ADR-0219）、根拠を見つけて証明する階層がパイプラインの一部になりました。この活動は必須成果物ではなく非ブロック出力ですが、実際のLLMトークン・費用・失敗原因は /flows でこの活動・目的別に集計されます。観測されない費用は統制されません。"
    },
    "why_it_matters_ko": "S1은 검증된 외부 근거 없이는 버전을 저장하지 않으므로(ADR-0219), 근거를 찾고 증명하는 계층이 파이프라인의 일부가 되었다. 이 활동은 필수 산출물이 아닌 비차단 출력이지만, 실제 LLM 토큰·비용과 실패 원인이 /flows에서 이 활동·목적 기준으로 집계된다 — 관측되지 않는 비용은 통제되지 않는다.",
    "category": "technical",
    "source": "ADR-0223; process/flow.spec.yaml S1.data-source-acquisition",
    "related": [
      "Search Diagnostics",
      "Assisted Search",
      "External Reference",
      "S1 Source-Domain Registry"
    ],
    "used_in": [
      "market-data-pipeline",
      "systematic-market-sizing"
    ],
    "owner": "market-intelligence-agent",
    "aliases_localized": {
      "en": [
        "Source acquisition activity",
        "Data source search",
        "data-source-acquisition activity"
      ],
      "ja": [
        "出典確保活動",
        "データソース検索",
        "データソース取得活動"
      ]
    }
  }
];
