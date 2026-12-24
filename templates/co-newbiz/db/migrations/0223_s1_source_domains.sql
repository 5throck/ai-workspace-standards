-- 0223_s1_source_domains.sql
-- @version 1.0.0
-- @reversible: true (purely additive — one new table, one index and the seed
-- rows from the shipped source-domain registry; no existing table or row is
-- touched. Rollback drops the table and its index; seed rows added or edited
-- after the migration are lost on an in-place rollback — the official rollback
-- path is pre-migration backup restore, scripts/co-newbiz/restore.ts, ADR-0014.)
-- ROLLBACK-SQL-BEGIN
--   DROP TABLE IF EXISTS s1_source_domain;
-- ROLLBACK-SQL-END
-- Pre-hook: pre-deploy backup (automatic). Post-hook: GET /api/health 200;
--   sqlite_master carries table s1_source_domain and index
--   idx_s1_source_domain_category_active; SELECT COUNT(*) FROM s1_source_domain
--   returns 101 on a clean database; PRAGMA foreign_key_check returns no rows.
--
-- Admin-managed S1 trusted source-domain registry (design
-- 2026-12-15-s1-search-source-acquisition-design D-4, §5.2 follow-up).
-- The JSON seed mirrors app/web-next/lib/s1-source-domains.json (validated
-- registry, version 2026-12-15) so the admin console can manage entries at
-- runtime; domains_json / markets_json are validated JSON arrays. The table is
-- seeded with source='seed' and active=1; created_at/updated_at use the fixed
-- registry version timestamp rather than a wall clock so the migration stays
-- deterministic (ADR-0014).

CREATE TABLE s1_source_domain (
  id TEXT PRIMARY KEY NOT NULL,
  name_ko TEXT NOT NULL,
  name_en TEXT NOT NULL,
  site_url TEXT,
  domains_json TEXT NOT NULL CHECK (json_valid(domains_json) = 1),
  category TEXT NOT NULL CHECK (category IN (
    'government_official',
    'financial_disclosure',
    'research_institute',
    'broker_research',
    'industry_association',
    'market_research',
    'trade_press',
    'generic_web'
  )),
  markets_json TEXT NOT NULL CHECK (json_valid(markets_json) = 1),
  priority INTEGER NOT NULL CHECK (priority BETWEEN 1 AND 3),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  source TEXT NOT NULL DEFAULT 'seed' CHECK (source IN ('seed', 'admin', 'learned')),
  notes TEXT,
  created_by TEXT,
  updated_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_s1_source_domain_category_active
  ON s1_source_domain(category, active);

INSERT INTO s1_source_domain (
  id, name_ko, name_en, site_url, domains_json, category, markets_json, priority, active, source, notes, created_by, updated_by, created_at, updated_at
) VALUES
  ('kdi', '한국개발연구원', 'KDI', NULL, '["kdi.re.kr"]', 'research_institute', '["domestic","global"]', 1, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('kiet', '산업연구원', 'KIET', NULL, '["kiet.re.kr"]', 'research_institute', '["domestic","global"]', 1, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('keei', '에너지경제연구원', 'KEEI', NULL, '["keei.re.kr"]', 'research_institute', '["domestic"]', 1, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('kistep', '한국과학기술기획평가원', 'KISTEP', NULL, '["kistep.re.kr"]', 'research_institute', '["domestic"]', 2, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('stepi', '과학기술정책연구원', 'STEPI', NULL, '["stepi.re.kr"]', 'research_institute', '["domestic"]', 2, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('kisdi', '정보통신정책연구원', 'KISDI', NULL, '["kisdi.re.kr"]', 'research_institute', '["domestic"]', 2, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('kiep', '대외경제정책연구원', 'KIEP', NULL, '["kiep.go.kr"]', 'research_institute', '["domestic","global"]', 2, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('koti', '한국교통연구원', 'KOTI', NULL, '["koti.re.kr"]', 'research_institute', '["domestic"]', 2, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('kei', '한국환경연구원', 'KEI', NULL, '["kei.re.kr"]', 'research_institute', '["domestic"]', 2, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('krihs', '국토연구원', 'KRIHS', NULL, '["krihs.re.kr"]', 'research_institute', '["domestic"]', 2, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('kotra', '대한무역투자진흥공사', 'KOTRA', NULL, '["kotra.or.kr"]', 'government_official', '["domestic","global"]', 2, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('bok', '한국은행', 'Bank of Korea', NULL, '["bok.or.kr"]', 'government_official', '["domestic"]', 1, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('kosis', '통계청 KOSIS', 'KOSTAT KOSIS', NULL, '["kosis.kr","kostat.go.kr"]', 'government_official', '["domestic"]', 1, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('motie', '산업통상자원부', 'Ministry of Trade, Industry and Energy', NULL, '["motie.go.kr"]', 'government_official', '["domestic"]', 1, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('customs', '관세청', 'Korea Customs Service', NULL, '["customs.go.kr"]', 'government_official', '["domestic","global"]', 2, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('kita', '한국무역협회', 'Korea International Trade Association', NULL, '["kita.net"]', 'industry_association', '["domestic","global"]', 2, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('kama', '한국자동차산업협회', 'Korea Automobile Manufacturers Association', NULL, '["kama.or.kr"]', 'industry_association', '["domestic"]', 2, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('ksia', '한국반도체산업협회', 'Korea Semiconductor Industry Association', NULL, '["ksia.or.kr"]', 'industry_association', '["domestic","global"]', 2, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('broker-miraeasset', '미래에셋증권 리서치', 'Mirae Asset Securities Research', NULL, '["securities.miraeasset.com"]', 'broker_research', '["domestic","global"]', 2, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('broker-koreainvestment', '한국투자증권 리서치', 'Korea Investment Securities Research', NULL, '["securities.koreainvestment.com"]', 'broker_research', '["domestic","global"]', 2, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('broker-samsung', '삼성증권 리서치', 'Samsung Securities Research', NULL, '["samsungpop.com"]', 'broker_research', '["domestic","global"]', 2, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('broker-kb', 'KB증권 리서치', 'KB Securities Research', NULL, '["kbsec.com"]', 'broker_research', '["domestic","global"]', 2, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('broker-nh', 'NH투자증권 리서치', 'NH Investment & Securities Research', NULL, '["nhqv.com"]', 'broker_research', '["domestic","global"]', 2, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('broker-hana', '하나증권 리서치', 'Hana Securities Research', NULL, '["hanaw.com"]', 'broker_research', '["domestic","global"]', 2, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('broker-shinhan', '신한투자증권 리서치', 'Shinhan Securities Research', NULL, '["shinhansec.com"]', 'broker_research', '["domestic","global"]', 2, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('broker-meritz', '메리츠증권 리서치', 'Meritz Securities Research', NULL, '["meritz.co.kr"]', 'broker_research', '["domestic","global"]', 3, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('broker-daishin', '대신증권 리서치', 'Daishin Securities Research', NULL, '["daishin.com"]', 'broker_research', '["domestic","global"]', 3, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('broker-kiwoom', '키움증권 리서치', 'Kiwoom Securities Research', NULL, '["kiwoom.com"]', 'broker_research', '["domestic","global"]', 3, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('iea', '국제에너지기구', 'IEA', NULL, '["iea.org"]', 'government_official', '["global"]', 1, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('irena', '국제재생에너지기구', 'IRENA', NULL, '["irena.org"]', 'government_official', '["global"]', 1, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('eia', '미국 에너지정보청', 'U.S. EIA', NULL, '["eia.gov"]', 'government_official', '["global"]', 1, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('oecd', '경제협력개발기구', 'OECD', NULL, '["oecd.org"]', 'government_official', '["global"]', 1, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('worldbank', '세계은행', 'World Bank', NULL, '["worldbank.org"]', 'government_official', '["global"]', 1, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('imf', '국제통화기금', 'IMF', NULL, '["imf.org"]', 'government_official', '["global"]', 1, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('eurostat', '유로스타트', 'Eurostat', NULL, '["ec.europa.eu"]', 'government_official', '["global"]', 1, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('us-census', '미국 인구조사국', 'U.S. Census Bureau', NULL, '["census.gov"]', 'government_official', '["global"]', 1, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('bea', '미국 경제분석국', 'U.S. BEA', NULL, '["bea.gov"]', 'government_official', '["global"]', 1, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('nrel', '미국 국립재생에너지연구소', 'NREL', NULL, '["nrel.gov"]', 'research_institute', '["global"]', 1, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('us-doe', '미국 에너지부', 'U.S. Department of Energy', NULL, '["energy.gov"]', 'government_official', '["global"]', 1, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('statista', '스타티스타', 'Statista', NULL, '["statista.com"]', 'market_research', '["global"]', 2, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('grandviewresearch', '그랜드뷰리서치', 'Grand View Research', NULL, '["grandviewresearch.com"]', 'market_research', '["global"]', 2, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('marketsandmarkets', '마켓앤마켓츠', 'MarketsandMarkets', NULL, '["marketsandmarkets.com"]', 'market_research', '["global"]', 2, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('bnef', '블룸버그NEF', 'BloombergNEF', NULL, '["about.bnef.com","bnef.com"]', 'market_research', '["global"]', 2, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('woodmac', '우드매켄지', 'Wood Mackenzie', NULL, '["woodmac.com"]', 'market_research', '["global"]', 2, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('precedenceresearch', '프리시던스리서치', 'Precedence Research', NULL, '["precedenceresearch.com"]', 'market_research', '["global"]', 3, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('mordorintelligence', '모르도르 인텔리전스', 'Mordor Intelligence', NULL, '["mordorintelligence.com"]', 'market_research', '["global"]', 3, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('broker-morganstanley', '모건스탠리 리서치', 'Morgan Stanley Research', NULL, '["morganstanley.com"]', 'broker_research', '["global"]', 3, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('broker-goldmansachs', '골드만삭스 리서치', 'Goldman Sachs Research', NULL, '["goldmansachs.com"]', 'broker_research', '["global"]', 3, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('trade-reuters', '로이터', 'Reuters', NULL, '["reuters.com"]', 'trade_press', '["domestic","global"]', 3, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('trade-bloomberg', '블룸버그', 'Bloomberg', NULL, '["bloomberg.com"]', 'trade_press', '["domestic","global"]', 3, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('trade-ft', '파이낸셜타임즈', 'Financial Times', NULL, '["ft.com"]', 'trade_press', '["global"]', 3, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('trade-nikkei', '닛케이', 'Nikkei', NULL, '["nikkei.com"]', 'trade_press', '["global"]', 3, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('trade-yonhap', '연합뉴스', 'Yonhap News', NULL, '["yna.co.kr"]', 'trade_press', '["domestic"]', 3, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('trade-mk', '매일경제', 'Maeil Business Newspaper', NULL, '["mk.co.kr"]', 'trade_press', '["domestic"]', 3, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('trade-hankyung', '한국경제', 'The Korea Economic Daily', NULL, '["hankyung.com"]', 'trade_press', '["domestic"]', 3, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('trade-koreaherald', '코리아헤럴드', 'The Korea Herald', NULL, '["koreaherald.com"]', 'trade_press', '["domestic","global"]', 3, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('gminsights', '글로벌 마켓 인사이츠', 'Global Market Insights', NULL, '["gminsights.com"]', 'market_research', '["global"]', 2, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('researchandmarkets', '리서치앤마켓츠', 'Research and Markets', NULL, '["researchandmarkets.com"]', 'market_research', '["global"]', 2, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('fortunebusinessinsights', '포춘 비즈니스 인사이트', 'Fortune Business Insights', NULL, '["fortunebusinessinsights.com"]', 'market_research', '["global"]', 2, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('futuremarketinsights', '퓨처 마켓 인사이트', 'Future Market Insights', NULL, '["futuremarketinsights.com"]', 'market_research', '["global"]', 2, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('imarcgroup', '아이마크 그룹', 'IMARC Group', NULL, '["imarcgroup.com"]', 'market_research', '["global"]', 2, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('technavio', '테크나비오', 'Technavio', NULL, '["technavio.com"]', 'market_research', '["global"]', 2, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('thebusinessresearchcompany', '더 비즈니스 리서치 컴퍼니', 'The Business Research Company', NULL, '["thebusinessresearchcompany.com"]', 'market_research', '["global"]', 3, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('coherentmarketinsights', '코히런트 마켓 인사이트', 'Coherent Market Insights', NULL, '["coherentmarketinsights.com"]', 'market_research', '["global"]', 3, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('dataintelo', '데이터인텔로', 'DataIntelo', NULL, '["dataintelo.com"]', 'market_research', '["global"]', 3, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('straitsresearch', '스트레이츠 리서치', 'Straits Research', NULL, '["straitsresearch.com"]', 'market_research', '["global"]', 3, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('verifiedmarketreports', '베리파이드 마켓 리포트', 'Verified Market Reports', NULL, '["verifiedmarketreports.com"]', 'market_research', '["global"]', 3, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('marketresearchintellect', '마켓 리서치 인텔렉트', 'Market Research Intellect', NULL, '["marketresearchintellect.com"]', 'market_research', '["global"]', 3, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('marketresearchfuture', '마켓 리서치 퓨처', 'Market Research Future', NULL, '["marketresearchfuture.com"]', 'market_research', '["global"]', 3, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('korea-dart', '한국 전자공시시스템 DART', 'Korea DART', NULL, '["dart.fss.or.kr","opendart.fss.or.kr"]', 'financial_disclosure', '["domestic","global"]', 1, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('krx-kind', '한국거래소 기업공시채널 KIND', 'KRX KIND', NULL, '["kind.krx.co.kr","krx.co.kr"]', 'financial_disclosure', '["domestic","global"]', 1, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('fss', '금융감독원', 'Financial Supervisory Service (FSS)', NULL, '["fss.or.kr"]', 'financial_disclosure', '["domestic","global"]', 2, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('us-sec-edgar', '미국 증권거래위원회 EDGAR', 'U.S. SEC EDGAR', NULL, '["sec.gov"]', 'financial_disclosure', '["global"]', 1, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('japan-edinet', '일본 금융청 전자공시 EDINET', 'Japan FSA EDINET', NULL, '["disclosure2.edinet-fsa.go.jp","edinet-fsa.go.jp"]', 'financial_disclosure', '["global"]', 1, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('japan-tdnet', '도쿄증권거래소 TDnet', 'Tokyo Stock Exchange TDnet', NULL, '["release.tdnet.info","tdnet.info"]', 'financial_disclosure', '["global"]', 2, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('japan-jpx', '일본거래소그룹 JPX', 'Japan Exchange Group (JPX)', NULL, '["jpx.co.jp"]', 'financial_disclosure', '["global"]', 2, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('uk-companieshouse', '영국 기업청 Companies House', 'UK Companies House', NULL, '["company-information.service.gov.uk","companieshouse.gov.uk"]', 'financial_disclosure', '["global"]', 1, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('uk-fca-nsm', '영국 금융행위청 국가저장소 NSM', 'UK FCA National Storage Mechanism', NULL, '["data.fca.org.uk","fca.org.uk"]', 'financial_disclosure', '["global"]', 2, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('eu-esma', '유럽증권시장감독청 ESMA(ESEF)', 'ESMA (ESEF)', NULL, '["esma.europa.eu"]', 'financial_disclosure', '["global"]', 2, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('germany-unternehmensregister', '독일 기업등록부 Unternehmensregister', 'Germany Unternehmensregister', NULL, '["unternehmensregister.de"]', 'financial_disclosure', '["global"]', 2, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('france-inpi', '프랑스 산업재산권연구소 INPI', 'France INPI', NULL, '["data.inpi.fr","inpi.fr"]', 'financial_disclosure', '["global"]', 2, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('france-amf', '프랑스 금융시장청 AMF', 'France AMF', NULL, '["amf-france.org"]', 'financial_disclosure', '["global"]', 2, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('canada-sedarplus', '캐나다 전자공시시스템 SEDAR+', 'Canada SEDAR+', NULL, '["sedarplus.ca"]', 'financial_disclosure', '["global"]', 1, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('china-cninfo', '중국 거대보 정보망 CNINFO', 'China CNINFO', NULL, '["cninfo.com.cn"]', 'financial_disclosure', '["global"]', 1, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('china-csrc', '중국 증권감독관리위원회 CSRC', 'China Securities Regulatory Commission', NULL, '["csrc.gov.cn"]', 'financial_disclosure', '["global"]', 2, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('india-mca', '인도 법인등록청 MCA', 'India Ministry of Corporate Affairs', NULL, '["mca.gov.in"]', 'financial_disclosure', '["global"]', 1, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('india-sebi', '인도 증권거래위원회 SEBI', 'Securities and Exchange Board of India', NULL, '["sebi.gov.in"]', 'financial_disclosure', '["global"]', 2, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('india-bse', '봄베이증권거래소 BSE', 'BSE India', NULL, '["bseindia.com"]', 'financial_disclosure', '["global"]', 2, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('india-nse', '인도국립증권거래소 NSE', 'National Stock Exchange of India', NULL, '["nseindia.com"]', 'financial_disclosure', '["global"]', 2, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('australia-asic', '호주 증권투자위원회 ASIC', 'Australian Securities and Investments Commission', NULL, '["asic.gov.au"]', 'financial_disclosure', '["global"]', 1, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('australia-asx', '호주증권거래소 ASX', 'Australian Securities Exchange', NULL, '["asx.com.au"]', 'financial_disclosure', '["global"]', 2, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('singapore-acra', '싱가포르 회계기업청 ACRA', 'Accounting and Corporate Regulatory Authority', NULL, '["acra.gov.sg"]', 'financial_disclosure', '["global"]', 1, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('singapore-sgx', '싱가포르거래소 SGX', 'Singapore Exchange', NULL, '["sgx.com"]', 'financial_disclosure', '["global"]', 2, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('hongkong-hkexnews', '홍콩거래소 공시 HKEXnews', 'HKEXnews', NULL, '["hkexnews.hk"]', 'financial_disclosure', '["global"]', 1, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('switzerland-six', '스위스거래소 SIX', 'SIX Swiss Exchange', NULL, '["six-group.com"]', 'financial_disclosure', '["global"]', 2, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('netherlands-kvk', '네덜란드 상공회의소 KVK', 'Netherlands Chamber of Commerce (KVK)', NULL, '["kvk.nl"]', 'financial_disclosure', '["global"]', 2, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('uk-ons', '영국 국가통계청 ONS', 'UK Office for National Statistics', NULL, '["ons.gov.uk"]', 'government_official', '["global"]', 2, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('france-insee', '프랑스 국립통계경제연구소 INSEE', 'France INSEE', NULL, '["insee.fr"]', 'government_official', '["global"]', 2, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('canada-statcan', '캐나다 통계청', 'Statistics Canada', NULL, '["statcan.gc.ca"]', 'government_official', '["global"]', 2, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('china-nbs', '중국 국가통계국 NBS', 'National Bureau of Statistics of China', NULL, '["stats.gov.cn"]', 'government_official', '["global"]', 2, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('australia-abs', '호주 통계청 ABS', 'Australian Bureau of Statistics', NULL, '["abs.gov.au"]', 'government_official', '["global"]', 2, 1, 'seed', NULL, NULL, NULL, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z');
