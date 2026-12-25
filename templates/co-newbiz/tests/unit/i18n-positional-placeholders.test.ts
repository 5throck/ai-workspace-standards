// Locale batch G (design 2026-12-17-locale-g-positional-placeholders-design):
// positional `{pN}` placeholder rename. Proves the frozen key→semantic-name
// maps cover every mapped catalog key in ko/en, the migrated admin/ops (G1),
// pages (G2), components (G3), stages.s1-s5 (G4), stages.s6-s8 (G5a),
// stages.s9-s12 (G5b) and small namespaces (G6) carry zero positional
// placeholders, zero positional placeholders remain anywhere in either catalog
// (the four percentile-name keys stay untouched and excluded), call-site
// bindings carry semantic names, and representative messages render identically
// in both locales through IntlMessageFormat.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ko from "../../app/web-next/locales/ko.json";
import en from "../../app/web-next/locales/en.json";
import { renderIcuMessage } from "./helpers/icu-render.ts";

type Catalog = Record<string, unknown>;

const ROOT = join(import.meta.dirname, "../..");
const MAPS_DIR = join(ROOT, "scripts/co-newbiz/placeholder-renames");

interface RenameMapFile {
  batch: string;
  namespaces: string[];
  keys: Record<string, Record<string, string>>;
  dynamicCallSites?: Array<{ file: string; namespace: string; map: Record<string, string> }>;
}

function loadMaps(): RenameMapFile[] {
  return readdirSync(MAPS_DIR)
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name) => JSON.parse(readFileSync(join(MAPS_DIR, name), "utf8")) as RenameMapFile);
}

function flatten(obj: Catalog, prefix = ""): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value !== null && typeof value === "object") Object.assign(out, flatten(value as Catalog, path));
    else out[path] = String(value);
  }
  return out;
}

const KO = flatten(ko as Catalog);
const EN = flatten(en as Catalog);
const POSITIONAL = /\{\s*p[1-8]\s*[,}]/;
const POSITIONAL_BINDING = /\{\s*p[1-8]\s*:/;
const MAPS = loadMaps();

function placeholderNames(value: string): string[] {
  return [...new Set([...value.matchAll(/\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*[,}]/g)].map((m) => m[1]))].sort();
}

describe("batch G — positional placeholder rename maps", () => {
  test("every mapped key exists in both catalogs with exactly the mapped placeholder names", () => {
    expect(MAPS.length).toBeGreaterThan(0);
    for (const map of MAPS) {
      for (const [key, mapping] of Object.entries(map.keys)) {
        const expected = [...new Set(Object.values(mapping))].sort();
        expect(placeholderNames(KO[key] ?? ""), `ko ${key}`).toEqual(expected);
        expect(placeholderNames(EN[key] ?? ""), `en ${key}`).toEqual(expected);
        expect(KO[key]).not.toMatch(POSITIONAL);
        expect(EN[key]).not.toMatch(POSITIONAL);
      }
    }
  });

  test("batch maps freeze the expected key/occurrence counts and only cover mapped namespaces", () => {
    const counts = Object.fromEntries(
      MAPS.map((map) => [
        map.batch,
        {
          keys: Object.keys(map.keys).length,
          // Count every placeholder token in the migrated catalog (a repeated
          // semantic placeholder counts twice, e.g. regionPriorConflictHead's {prior}).
          occurrences: Object.keys(map.keys).reduce(
            (sum, key) => sum + (KO[key]?.match(/\{\s*[A-Za-z_][A-Za-z0-9_]*\s*[,}]/g)?.length ?? 0),
            0,
          ),
        },
      ]),
    );
    expect(counts["admin-ops"]).toEqual({ keys: 88, occurrences: 109 });
    expect(counts.pages).toEqual({ keys: 111, occurrences: 131 });
    expect(counts.components).toEqual({ keys: 114, occurrences: 161 });
    expect(counts["stages-s1-s5"]).toEqual({ keys: 143, occurrences: 187 });
    expect(counts["stages-s6-s8"]).toEqual({ keys: 111, occurrences: 176 });
    expect(counts["stages-s9-s12"]).toEqual({ keys: 99, occurrences: 127 });
    expect(counts["small-namespaces"]).toEqual({ keys: 15, occurrences: 17 });
    // Final batch G totals across all seven frozen maps (no duplicate keys).
    const allKeys = MAPS.flatMap((map) => Object.keys(map.keys));
    expect(allKeys).toHaveLength(681);
    expect(new Set(allKeys).size).toBe(681);
    expect(MAPS.reduce((sum, map) => sum + Object.keys(map.keys).length, 0)).toBe(681);
    expect(Object.values(counts).reduce((sum, c) => sum + c.occurrences, 0)).toBe(908);
    const smallMap = MAPS.find((map) => map.batch === "small-namespaces");
    expect(smallMap).toBeDefined();
    expect(smallMap!.namespaces).toEqual(["s1Reference", "market.sizing", "common"]);
    expect(Object.keys(smallMap!.keys).every((key) => /^(?:s1Reference|market\.sizing|common)\./.test(key))).toBe(true);
    const pagesMap = MAPS.find((map) => map.batch === "pages");
    expect(pagesMap).toBeDefined();
    expect(pagesMap!.namespaces.every((ns) => ns.startsWith("pages."))).toBe(true);
    expect(Object.keys(pagesMap!.keys).every((key) => key.startsWith("pages."))).toBe(true);
    const adminMap = MAPS.find((map) => map.batch === "admin-ops");
    expect(adminMap!.namespaces.every((ns) => ns.startsWith("admin."))).toBe(true);
    const componentsMap = MAPS.find((map) => map.batch === "components");
    expect(componentsMap).toBeDefined();
    expect(componentsMap!.namespaces.every((ns) => ns.startsWith("components."))).toBe(true);
    expect(Object.keys(componentsMap!.keys).every((key) => key.startsWith("components."))).toBe(true);
    const stagesMap = MAPS.find((map) => map.batch === "stages-s1-s5");
    expect(stagesMap).toBeDefined();
    expect(stagesMap!.namespaces).toHaveLength(30);
    expect(stagesMap!.namespaces.every((ns) => /^stages\.s[1-5]\./.test(ns))).toBe(true);
    expect(Object.keys(stagesMap!.keys).every((key) => /^stages\.s[1-5]\./.test(key))).toBe(true);
    const stages68Map = MAPS.find((map) => map.batch === "stages-s6-s8");
    expect(stages68Map).toBeDefined();
    expect(stages68Map!.namespaces).toHaveLength(19);
    expect(stages68Map!.namespaces.every((ns) => /^stages\.s(?:67|8)\./.test(ns))).toBe(true);
    expect(Object.keys(stages68Map!.keys).every((key) => /^stages\.s(?:67|8)\./.test(key))).toBe(true);
    const stages912Map = MAPS.find((map) => map.batch === "stages-s9-s12");
    expect(stages912Map).toBeDefined();
    expect(stages912Map!.namespaces).toHaveLength(15);
    expect(stages912Map!.namespaces.every((ns) => /^stages\.s(?:9|1[0-2])\./.test(ns))).toBe(true);
    expect(Object.keys(stages912Map!.keys).every((key) => /^stages\.s(?:9|1[0-2])\./.test(key))).toBe(true);
  });

  test("migrated admin/ops, pages, components, stages.s1-s12 and small namespaces carry zero positional placeholders; percentile names stay untouched", () => {
    for (const map of MAPS) {
      for (const ns of map.namespaces) {
        const offending = [...Object.entries(KO), ...Object.entries(EN)].filter(
          ([key, value]) => key.startsWith(`${ns}.`) && POSITIONAL.test(value),
        );
        expect(offending, ns).toEqual([]);
      }
    }
    // Batch G is complete: no positional {pN} placeholder remains anywhere in either catalog.
    expect(Object.entries(KO).filter(([, value]) => POSITIONAL.test(value))).toEqual([]);
    expect(Object.entries(EN).filter(([, value]) => POSITIONAL.test(value))).toEqual([]);
    // Four non-positional percentile-name keys (payload namespace) are intentionally excluded.
    const percentileKeys = [
      "payload.s8.invest_uncertainty.total",
      "payload.s8.bc.summary.distribution.npv",
      "payload.s8.bc.summary.risk.downside_stress",
      "payload.report.npv_line",
    ];
    for (const key of percentileKeys) {
      expect(KO[key], key).toMatch(/\{p(?:05|50|95)\b/);
      expect(EN[key], key).toMatch(/\{p(?:05|50|95)\b/);
      expect(KO[key], key).not.toMatch(POSITIONAL);
      expect(EN[key], key).not.toMatch(POSITIONAL);
    }
  });

  test("final state has zero remaining positional placeholders and no unmigrated namespaces", () => {
    const mappedNamespaces = MAPS.flatMap((map) => map.namespaces);
    const mappedKeys = new Set(MAPS.flatMap((map) => Object.keys(map.keys)));
    const unmigratedKeys = Object.keys(KO).filter(
      (key) =>
        !mappedKeys.has(key) &&
        !mappedNamespaces.some((ns) => key.startsWith(`${ns}.`)) &&
        POSITIONAL.test(KO[key] ?? ""),
    );
    expect(unmigratedKeys).toEqual([]);
    const remainingOccurrences = Object.values(KO).reduce(
      (sum, value) => sum + (String(value).match(/\{\s*p[1-8]\s*[,}]/g)?.length ?? 0),
      0,
    );
    expect(remainingOccurrences).toBe(0);
    expect(Object.values(EN).every((value) => !POSITIONAL.test(String(value)))).toBe(true);
    // Every non-percentile positional key is covered by a frozen map.
    for (const key of [
      "s1Reference.baseLabel",
      "s1Reference.latestLabel",
      "s1Reference.legacyReferenceLabel",
      "s1Reference.derivedLatestLabel",
      "s1Reference.nameFallbackLabel",
      "s1Reference.affectedVersionLabel",
      "market.sizing.growth.growthGapText",
      "market.sizing.growth.baseMismatchText",
      "market.sizing.countryData.fallbackRegion",
      "market.sizing.countryData.optionLabel",
      "market.sizing.countryData.coverage.registryRelativeValue",
      "common.gate.lockedReason",
      "common.closureType.hintGraduatedToCore",
      "common.closureType.hintDivested",
      "common.closureType.hintKilledWithLearning",
    ]) {
      expect(mappedKeys.has(key), key).toBe(true);
    }
    expect(Object.keys(KO).filter((key) => /^s1Reference\.|^market\.sizing\./.test(key)).length).toBeGreaterThan(15);
    expect(KO["s1Reference.baseLabel"]).toBe("S1 v{version} 기준");
    expect(EN["s1Reference.baseLabel"]).toBe("Based on S1 v{version}");
    expect(KO["s1Reference.latestLabel"]).toBe("S1 최신 v{version} 완료");
    expect(EN["s1Reference.latestLabel"]).toBe("Latest S1 v{version} completed");
    expect(KO["s1Reference.legacyReferenceLabel"]).toBe("참고: 현재 연결 v{version}");
    expect(EN["s1Reference.legacyReferenceLabel"]).toBe("Reference: currently linked v{version}");
    expect(KO["s1Reference.derivedLatestLabel"]).toBe("최신 버전 참고(미고정) v{version}");
    expect(EN["s1Reference.derivedLatestLabel"]).toBe("Latest version reference (unpinned) v{version}");
    expect(KO["s1Reference.nameFallbackLabel"]).toBe("산업 명칭 기반 참고 버전 v{version}");
    expect(EN["s1Reference.nameFallbackLabel"]).toBe("Industry-name reference version v{version}");
    expect(KO["s1Reference.affectedVersionLabel"]).toBe("기준 버전 {version}");
    expect(EN["s1Reference.affectedVersionLabel"]).toBe("baseline version {version}");
    expect(KO["market.sizing.growth.growthGapText"]).toBe("성장률 격차 {gap}% (같은 기준)");
    expect(EN["market.sizing.growth.growthGapText"]).toBe("Growth gap {gap}% (same basis)");
    expect(KO["market.sizing.growth.baseMismatchText"]).toBe(
      "기준 불일치 크기 차이 {difference}% — 성장률 격차로 해석하지 않습니다",
    );
    expect(EN["market.sizing.growth.baseMismatchText"]).toBe(
      "Base-mismatched size difference {difference}% — not a growth gap",
    );
    expect(KO["market.sizing.countryData.fallbackRegion"]).toBe("권역 값 대체 ({region})");
    expect(EN["market.sizing.countryData.fallbackRegion"]).toBe("Region fallback ({region})");
    expect(KO["market.sizing.countryData.optionLabel"]).toBe("{name} ({code})");
    expect(EN["market.sizing.countryData.optionLabel"]).toBe("{name} ({code})");
    expect(KO["market.sizing.countryData.coverage.registryRelativeValue"]).toBe("레지스트리 기준 {value}%");
    expect(EN["market.sizing.countryData.coverage.registryRelativeValue"]).toBe("{value}% relative to registry");
    expect(KO["common.gate.lockedReason"]).toBe("{blockerGate} GO가 기록된 뒤에 {gate} 결정을 기록할 수 있습니다.");
    expect(EN["common.gate.lockedReason"]).toBe(
      "A {blockerGate} GO must be recorded before the {gate} decision can be recorded.",
    );
    expect(KO["common.closureType.hintGraduatedToCore"]).toBe(
      "S12 전환 결정 ''{transition}''와 인계 기록이 있어야 합니다.",
    );
    expect(EN["common.closureType.hintGraduatedToCore"]).toBe(
      "The S12 transition decision ''{transition}'' and a handoff record are required.",
    );
    expect(KO["common.closureType.hintDivested"]).toBe("S12 전환 결정 ''{transition}''와 처분 계획이 있어야 합니다.");
    expect(EN["common.closureType.hintDivested"]).toBe(
      "The S12 transition decision ''{transition}'' and a disposal plan are required.",
    );
    expect(KO["common.closureType.hintKilledWithLearning"]).toBe(
      "S12 전환 결정 ''{transition}''와 학습 포착 기록이 있어야 합니다.",
    );
    expect(EN["common.closureType.hintKilledWithLearning"]).toBe(
      "The S12 transition decision ''{transition}'' and a learning capture record are required.",
    );
  });

  test("ICU plural and select structure is preserved with the semantic names", () => {
    expect(KO["admin.connectedApps.userCount"]).toBe("{count, plural, other {#명}}");
    expect(EN["admin.connectedApps.userCount"]).toBe("{count, plural, one {# user} other {# users}}");
    expect(EN["admin.connectedApps.stoppedToast"]).toContain(
      "{connections, plural, one {# connection} other {# connections}}",
    );
    expect(KO["admin.connectedApps.stoppedToast"]).toContain(
      "{connections, plural, other {#개 연결이 해지되었습니다}}",
    );
    expect(KO["admin.watches.rulesCount"]).toBe("{enabled} / {total}");
    expect(EN["admin.watches.rulesCount"]).toBe("{enabled} / {total}");
    expect(KO["pages.flows.dryRunSession.ledgerLine"]).toBe(
      "LLM 호출 {calls, plural, other {#회}} · 런 {runs, plural, other {#회}}",
    );
    expect(EN["pages.flows.dryRunSession.ledgerLine"]).toBe(
      "{calls, plural, one {# LLM call} other {# LLM calls}} · {runs, plural, one {# run} other {# runs}}",
    );
    expect(KO["pages.flows.graph.markers.detailsSummary"]).toBe("마커 해설 {count, plural, other {#건}}");
    expect(EN["pages.flows.graph.markers.detailsSummary"]).toBe(
      "{count, plural, one {# marker note} other {# marker notes}}",
    );
    expect(KO["components.capabilityJudgement.editor.p1ItemS"]).toBe(" ({count, plural, other {#건}})");
    expect(EN["components.capabilityJudgement.editor.p1ItemS"]).toBe(
      " ({count, plural, one {# item} other {# items}})",
    );
    expect(KO["components.capabilityJudgement.editor.p1MoreRowSExceed"]).toBe(
      "{rows, plural, other {#개 행}}은 한 번에 {limit}개까지라 다음 제안에서 처리합니다.",
    );
    expect(EN["components.capabilityJudgement.editor.p1MoreRowSExceed"]).toBe(
      "{rows, plural, one {# row} other {# rows}} over the {limit}-row batch limit will be handled in the next proposal run.",
    );
    expect(EN["components.brownfieldTarget.evalTab.pendingChanges"]).toBe(
      "{count, plural, one {# unsaved change} other {# unsaved changes}} — scores refresh after saving",
    );
    expect(KO["components.brownfieldTarget.evalTab.pendingChanges"]).toBe(
      "저장 전 변경 {count, plural, other {#건}} — 점수는 저장 후 갱신됩니다",
    );
    expect(EN["components.segmentRemapDialog.appliedP1P2"]).toBe(
      "Moved {references, plural, one {# stored reference} other {# stored references}} — {opportunities, plural, one {# opportunity} other {# opportunities}}.",
    );
    expect(KO["components.segmentRemapDialog.appliedP1P2"]).toBe(
      "저장된 참조 {references, plural, other {#건}}을 옮겼습니다 — 기회 {opportunities, plural, other {#건}}.",
    );
    expect(KO["stages.s5.stage.p1ItemSSavedTotal"]).toBe("{count, plural, other {#건}} 저장 · 합계 {total}");
    expect(EN["stages.s5.stage.p1ItemSSavedTotal"]).toBe(
      "{count, plural, one {# item} other {# items}} saved · total {total}",
    );
    expect(KO["stages.s3.synergyFlowDiagram.p1CandidateS"]).toBe("후보 {count, plural, other {#건}}");
    expect(EN["stages.s3.synergyFlowDiagram.p1CandidateS"]).toBe(
      "{count, plural, one {# candidate} other {# candidates}}",
    );
    expect(KO["stages.s5.capabilityCost.excludingP1ItemS"]).toBe(", 외화 {count, plural, other {#건}} 제외");
    expect(EN["stages.s5.capabilityCost.excludingP1ItemS"]).toBe(
      ", excluding {count, plural, one {# foreign-currency item} other {# foreign-currency items}}",
    );
    expect(KO["stages.s1.sizingCharts.regionPriorConflictHead"]).toBe(
      "복수 근거 불일치 — {prior}와 {conflict}가 권역에서 {gap}%p 어긋남. {prior}를 채택했고 사람 판정 대기",
    );
    expect(EN["stages.s1.sizingCharts.regionPriorConflictHead"]).toBe(
      "Sources in conflict — {prior} and {conflict} differ by {gap}pp on a region; {prior} used, pending human adjudication",
    );
    expect(KO["stages.s67.shortlistSection.p1ItemS"]).toBe(" ({count, plural, other {#건}})");
    expect(EN["stages.s67.shortlistSection.p1ItemS"]).toBe(" ({count, plural, one {# item} other {# items}})");
    expect(KO["stages.s67.shortlistSection.p1UnconfirmedProposalSIncluded"]).toBe(
      " (미확정 제안 {count, plural, other {#건}} 포함)",
    );
    expect(EN["stages.s67.shortlistSection.p1UnconfirmedProposalSIncluded"]).toBe(
      " ({count, plural, one {# unconfirmed proposal} other {# unconfirmed proposals}} included)",
    );
    expect(KO["stages.s8.stage.cleanUpP1LegacyModel"]).toBe("예전 모델 {count, plural, other {#건}} 정리");
    expect(EN["stages.s8.stage.cleanUpP1LegacyModel"]).toBe(
      "Clean up {count, plural, one {# legacy model} other {# legacy models}}",
    );
    expect(EN["stages.s8.stage.unreferencedP1CaseSAre"]).toBe(
      "Unreferenced {unreferenced, plural, one {# case is} other {# cases are}} deleted (with audit records); {referenced, plural, one {# referenced case is} other {# cases referenced are}} archived, not deleted. Models with a target are untouched.",
    );
    expect(KO["stages.s8.wacc.betaPanel.collectDone"]).toBe(
      "수집을 마쳤습니다. 관측치 {count, plural, other {#건}}을 기록했습니다.",
    );
    expect(EN["stages.s8.wacc.betaPanel.collectDone"]).toBe(
      "Collection finished. {count, plural, one {# observation} other {# observations}} recorded.",
    );
    expect(KO["stages.s8.wacc.waccPanel.savedWithWarningsP1"]).toBe(
      "검토가 필요한 경고 {count, plural, other {#건}}이 있습니다. 위쪽 상태 표시에서 확인하세요.",
    );
    expect(EN["stages.s8.wacc.waccPanel.savedWithWarningsP1"]).toBe(
      "{count, plural, one {# warning needs} other {# warnings need}} your review — see the status badge above.",
    );
    expect(KO["stages.s11.baselineConfirm.p1ItemSStillNeed"]).toBe(
      "확인 근거가 필요한 항목이 {count, plural, other {#건}} 남았습니다.",
    );
    expect(EN["stages.s11.baselineConfirm.p1ItemSStillNeed"]).toBe(
      "{count, plural, one {# item still needs} other {# items still need}} confirmation evidence.",
    );
    expect(KO["stages.s11.executionBaseline.p1P2ItemS"]).toBe("{message} ({count, plural, other {#건}})");
    expect(EN["stages.s11.executionBaseline.p1P2ItemS"]).toBe(
      "{message} ({count, plural, one {# item} other {# items}})",
    );
    expect(KO["stages.s11.stage.p1JudgementSPendingP2"]).toBe(
      "판정 {total, plural, other {#건}} · 대기 {pending}건 · 미판정 {unjudged}건 · 필수 미충족 {unmet}건",
    );
    expect(EN["stages.s11.stage.p1JudgementSPendingP2"]).toBe(
      "{total, plural, one {# judgement} other {# judgements}} · pending {pending} · unjudged {unjudged} · unmet required {unmet}",
    );
    expect(KO["stages.s12.postManagement.recordedP2MeasurementSFor"]).toBe(
      "{cycle} 주기의 측정 {count, plural, other {#건}}을 기록했습니다. 목표 대비 값은 참고 증적이며 판정은 사람이 합니다.",
    );
    expect(EN["stages.s12.postManagement.recordedP2MeasurementSFor"]).toBe(
      "Recorded {count, plural, one {# measurement} other {# measurements}} for cycle {cycle}. Values vs targets are reference evidence; the judgement is a person's.",
    );
    expect(KO["stages.s9.stage.proposalP1DoneP2Proposal"]).toBe(
      "산업 맞춤 제안 {action} 완료 (제안 {count, plural, other {#건}}) — 제안 상태로만 기록되었습니다. 승인 전까지 완료 기준에 반영되지 않습니다.",
    );
    expect(EN["stages.s9.stage.proposalP1DoneP2Proposal"]).toBe(
      "Industry-tailored proposal {action} done ({count, plural, one {# proposal} other {# proposals}}) — recorded as proposals only. Not reflected in completion criteria until approved.",
    );
  });

  test("admin, pages, components and stages.s1-s12 production sources/tests carry no positional { pN: bindings", () => {
    const roots = [
      "app/web-next/components/admin",
      "app/web-next/app/admin",
      "app/web-next/app/flows",
      "app/web-next/app/deals",
      "app/web-next/app/settings/connected-apps",
      "app/web-next/app/opportunities",
      "app/web-next/app/brownfield",
      "app/web-next/components/deals",
    ];
    const files: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) files.push(full);
      }
    };
    for (const root of roots) walk(join(ROOT, root));
    for (const name of readdirSync(join(ROOT, "tests/unit"))) {
      if (name.startsWith("admin-") && name.endsWith(".test.ts")) files.push(join(ROOT, "tests/unit", name));
    }
    for (const name of ["dry-run-view.test.ts", "flows-console-view.test.ts", "connected-apps-page.test.ts"]) {
      files.push(join(ROOT, "tests/unit", name));
    }
    // directory-scoped page sources are not single files (milestones/partnership/proxy-chain).
    for (const dir of [
      "app/web-next/app/projects/[id]/milestones",
      "app/web-next/app/projects/[id]/partnership",
      "app/web-next/app/projects/[id]/proxy-chain",
    ]) {
      for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
        if (entry.isFile() && (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx"))) {
          files.push(join(ROOT, dir, entry.name));
        }
      }
    }
    files.push(join(ROOT, "tests/unit/schedule-cron-picker.test.ts"));
    files.push(join(ROOT, "app/web-next/app/flows/flows-view-lib.ts"));
    // Batch G3 — components.* production sources (TargetScopeEditor's
    // `market.sizing.countryData.optionLabel` binding migrated in G6;
    // TargetEvalTab's `stages.s67.aiEval.acceptOneLabel` migrated in G5a).
    for (const rel of [
      "app/web-next/components/DriverLinksPanel.tsx",
      "app/web-next/components/EntryMarketContextStrip.tsx",
      "app/web-next/components/EntryMarketDerivationPanel.tsx",
      "app/web-next/components/FinancialAnalysisPanel.tsx",
      "app/web-next/components/SegmentRemapDialog.tsx",
      "app/web-next/components/brownfield-target/CompetitorRegistryBlock.tsx",
      "app/web-next/components/brownfield-target/TargetAiProfileTab.tsx",
      "app/web-next/components/brownfield-target/TargetDataTabs.tsx",
      "app/web-next/components/brownfield-target/TargetOverviewTabs.tsx",
      "app/web-next/components/brownfield-target/TargetPrecheckTab.tsx",
      "app/web-next/components/stages/CapabilityAttainabilityPanel.tsx",
      "app/web-next/components/stages/CapabilityHeldDialog.tsx",
      "app/web-next/components/stages/CapabilityJudgementDialog.tsx",
      "app/web-next/components/stages/CapabilityJudgementEditor.tsx",
      "app/web-next/components/stages/CapabilityJudgementTable.tsx",
      "app/web-next/components/stages/our-company/BusinessTargetsPanel.tsx",
      "app/web-next/components/stages/our-company/MembersPanel.tsx",
      "app/web-next/components/stages/our-company/ProfileEvidence.tsx",
      "app/web-next/components/stages/our-company/ProfileFinancialsTab.tsx",
      "app/web-next/components/stages/our-company/profile-evidence.ts",
      "app/web-next/components/stages/our-company/useOurGroups.ts",
      "app/web-next/lib/s5-linkage-labels.ts",
      "tests/unit/capability-s3-simplification.test.ts",
      "tests/unit/capability-attainability-panel.test.ts",
      "tests/unit/profile-user-evidence.test.ts",
      "tests/unit/s7-eval-save-and-gate-hint.test.ts",
      "tests/unit/s5-connect.test.ts",
      "tests/unit/s8-s5-pnl.test.ts",
      // Batch G4 — stages.s1-s5 production sources and updated expectations.
      "app/web-next/components/stages/CapabilityCostBlock.tsx",
      "app/web-next/components/stages/EntryStrategySection.tsx",
      "app/web-next/components/stages/GreenfieldStage.tsx",
      "app/web-next/components/stages/InvestmentSummaryCharts.tsx",
      "app/web-next/components/stages/OpportunityFunnelStage.tsx",
      "app/web-next/components/stages/StaffingPlanSection.tsx",
      "app/web-next/components/stages/market/CalibrationPanel.tsx",
      "app/web-next/components/stages/market/CalibrationProposals.tsx",
      "app/web-next/components/stages/market/DataSourceRequiredNotice.tsx",
      "app/web-next/components/stages/market/IndustryTable.tsx",
      "app/web-next/components/stages/market/LegacyReferenceAlertDialog.tsx",
      "app/web-next/components/stages/market/LinkCandidatesModal.tsx",
      "app/web-next/components/stages/market/MarketReport.tsx",
      "app/web-next/components/stages/market/PropagationPanel.tsx",
      "app/web-next/components/stages/market/SearchAssistSection.tsx",
      "app/web-next/components/stages/market/SearchDiagnosticsPanel.tsx",
      "app/web-next/components/stages/market/SizingCharts.growth.tsx",
      "app/web-next/components/stages/market/SizingCharts.tsx",
      "app/web-next/components/stages/market/SizingScenarioCharts.tsx",
      "app/web-next/components/stages/market/SupersedeReferenceButton.tsx",
      "app/web-next/components/stages/market/useMarketLinking.ts",
      "app/web-next/components/stages/market/useMarketList.ts",
      "app/web-next/components/stages/market/useSizingReport.ts",
      "app/web-next/components/stages/route-decision/DecisionHistory.tsx",
      "app/web-next/components/stages/route-decision/DecisionTab.tsx",
      "app/web-next/components/stages/route-decision/EvalTab.tsx",
      "app/web-next/components/stages/route-decision/FactGrid.tsx",
      "app/web-next/components/stages/synergy/NewSynergyForm.tsx",
      "app/web-next/components/stages/synergy/SynergyCapabilityTab.tsx",
      "app/web-next/components/stages/synergy/SynergyFlowDiagram.tsx",
      "app/web-next/components/stages/synergy/SynergyLinkageTab.tsx",
      "app/web-next/components/stages/synergy/SynergyListSection.tsx",
      "app/web-next/components/stages/synergy/SynergyResult.tsx",
      "app/web-next/components/stages/synergy/SynergyScoreEvidence.tsx",
      "app/web-next/components/stages/synergy/SynergyTabs.tsx",
      "app/web-next/components/stages/synergy/useSynergyList.ts",
      "tests/unit/capability-linkage.test.ts",
      "tests/unit/greenfield-investment-save.test.ts",
      "tests/unit/holding-assessment.test.ts",
      "tests/unit/investment-units.test.ts",
      "tests/unit/s1-data-source-required-ui.test.ts",
      "tests/unit/s1-region-prior.test.ts",
      "tests/unit/s1-legacy-reference-retirement-ui.test.ts",
      "tests/unit/calibration-panel-render.test.ts",
      "tests/unit/sizing-propagation-render.test.ts",
      "tests/unit/i18n-paired-tag-tripwire.test.ts",
      "tests/unit/i18n-plural-quality.test.ts",
      // Batch G5a — stages.s67–s8 production sources and updated expectations.
      "app/web-next/components/brownfield-target/TargetEvalTab.tsx",
      "app/web-next/components/stages/S8LensStrip.tsx",
      "app/web-next/components/stages/S8PartHeader.tsx",
      "app/web-next/components/stages/TechnicalLensPanel.tsx",
      "app/web-next/components/stages/BepAnalysisPanel.tsx",
      "app/web-next/components/stages/BusinessCaseStage.tsx",
      "app/web-next/components/stages/brownfield/AiEvalPromote.tsx",
      "app/web-next/components/stages/brownfield/useBrownfieldTargets.ts",
      "app/web-next/components/stages/brownfield/ShortlistSection.tsx",
      "app/web-next/components/stages/brownfield/evalBrief.ts",
      "app/web-next/components/stages/brownfield/LonglistTable.tsx",
      "app/web-next/components/stages/brownfield/DiscoveryPanels.tsx",
      "app/web-next/components/business-case/ValuationMethodology.tsx",
      "app/web-next/components/business-case/ParamsPanel.tsx",
      "app/web-next/components/business-case/GoalAttainment.tsx",
      "app/web-next/components/business-case/TargetCostingPanel.tsx",
      "app/web-next/components/business-case/S5ConnectBlock.tsx",
      "app/web-next/components/business-case/GoalsPanel.tsx",
      "app/web-next/components/wacc/BetaPanel.tsx",
      "app/web-next/components/wacc/WaccPanel.tsx",
      "tests/unit/s8-goals-ui.test.ts",
      // Batch G5b — stages.s9–s12 production sources and updated expectations.
      "app/web-next/components/stages/BaselineConfirmDialog.tsx",
      "app/web-next/components/stages/BrownfieldScopePanel.tsx",
      "app/web-next/components/stages/CapabilityDdTab.tsx",
      "app/web-next/components/stages/CapexTrancheTable.tsx",
      "app/web-next/components/stages/DdStage.tsx",
      "app/web-next/components/stages/DealStructureStage.tsx",
      "app/web-next/components/stages/EstablishmentModePanel.tsx",
      "app/web-next/components/stages/EstablishmentPanel.tsx",
      "app/web-next/components/stages/ExecutionBaselinePanel.tsx",
      "app/web-next/components/stages/GreenfieldScopePanel.tsx",
      "app/web-next/components/stages/IcReviewStage.tsx",
      "app/web-next/components/stages/IcReviewStepsPanel.tsx",
      "app/web-next/components/stages/PolicyMigrationPanel.tsx",
      "app/web-next/components/stages/PortfolioStage.tsx",
      "app/web-next/components/stages/PostManagementPanel.tsx",
      "app/web-next/components/stages/S10Frame.tsx",
      "app/web-next/lib/execution-baseline-view.ts",
      "tests/unit/brownfield-dd-view.test.ts",
      "tests/unit/execution-baseline-view.test.ts",
      "tests/unit/table-sizing.test.ts",
      // Batch G6 — small-namespace production sources and updated expectations.
      "app/web-next/components/ClosureModal.tsx",
      "app/web-next/components/GateDecisionPanel.tsx",
      "app/web-next/components/S1ReferenceBanner.tsx",
      "app/web-next/components/TargetScopeEditor.tsx",
      "app/web-next/components/stages/market/PinningViews.tsx",
      "tests/unit/gate-sequence-view.test.ts",
      "tests/unit/s1-reference-ui.test.ts",
    ]) {
      files.push(join(ROOT, rel));
    }
    for (const file of files) {
      expect(readFileSync(file, "utf8"), file).not.toMatch(POSITIONAL_BINDING);
    }
    const ddStageSrc = readFileSync(join(ROOT, "app/web-next/components/stages/DdStage.tsx"), "utf8");
    expect(ddStageSrc).toContain('t("reviewStatusP1", { marker: DRAFT_AI_MARKER })');
    expect(ddStageSrc).toContain('t("p1Checklist", {\n                      domain: resolveLabelTokens(');
    const execBaselineLibSrc = readFileSync(join(ROOT, "app/web-next/lib/execution-baseline-view.ts"), "utf8");
    expect(execBaselineLibSrc).toContain('verdictDiffChip", { difference: fmtMoney(rec.difference) }');
    expect(execBaselineLibSrc).toContain('rowLink", { gates: gatesRef, source: src }');
    const execBaselineTestSrc = readFileSync(join(ROOT, "tests/unit/execution-baseline-view.test.ts"), "utf8");
    expect(execBaselineTestSrc).toContain("params.difference");
    expect(execBaselineTestSrc).toContain("params.max");
    expect(execBaselineTestSrc).not.toMatch(/\.params\.p[1-8]\b/);
    const targetScopeSrc = readFileSync(join(ROOT, "app/web-next/components/TargetScopeEditor.tsx"), "utf8");
    expect(targetScopeSrc).toContain('t("confidenceP1", { grade: linked.confidence_grade })');
    expect(targetScopeSrc).toContain('t("unitP1", { unit: linked.scope.unit_basis })');
    expect(targetScopeSrc).toContain('ts("countryData.optionLabel", { name: name, code: opt.iso_code })');
    expect(targetScopeSrc).not.toContain("{ p1: linked.confidence_grade }");
    expect(targetScopeSrc).not.toContain("{ p1: r.label");
    expect(targetScopeSrc).not.toContain("{ p1: name, p2: opt.iso_code }");
    const targetEvalSrc = readFileSync(
      join(ROOT, "app/web-next/components/brownfield-target/TargetEvalTab.tsx"),
      "utf8",
    );
    expect(targetEvalSrc).toContain('t("scoreOf100", { score: catScore.score })');
    expect(targetEvalSrc).toContain('ta("acceptOneLabel", { item: it.label })');
    expect(targetEvalSrc).not.toContain("{ p1: catScore.score }");
    expect(targetEvalSrc).not.toContain("{ p1: it.label }");
    const gateDecisionSrc = readFileSync(join(ROOT, "app/web-next/components/GateDecisionPanel.tsx"), "utf8");
    expect(gateDecisionSrc).toContain('t("recordTheP1P2Decision", { gate:');
    expect(gateDecisionSrc).not.toMatch(/recordTheP1P2Decision[\s\S]{0,140}?\bp[1-8]\s*:/);
    expect(gateDecisionSrc).not.toContain("{ p1: labelOf(g) }");
    const closureModalSrc = readFileSync(join(ROOT, "app/web-next/components/ClosureModal.tsx"), "utf8");
    expect(closureModalSrc).toContain("transition: tr(");
    expect(closureModalSrc).not.toContain("p1: tr(");
    const gateDecisionLockedSrc = readFileSync(join(ROOT, "app/web-next/components/GateDecisionPanel.tsx"), "utf8");
    expect(gateDecisionLockedSrc).toContain("blockerGate: tr(GATE_LABEL_KEY[gateBlocker] ?? gateBlocker)");
    expect(gateDecisionLockedSrc).toContain("gate: tr(GATE_LABEL_KEY[form.gate] ?? form.gate)");
    expect(gateDecisionLockedSrc).not.toContain("p1: tr(GATE_LABEL_KEY[gateBlocker]");
    const s1BannerSrc = readFileSync(join(ROOT, "app/web-next/components/S1ReferenceBanner.tsx"), "utf8");
    expect(s1BannerSrc).toContain('t("baseLabel", { version: pinNo ?? "-" })');
    expect(s1BannerSrc).toContain('t("legacyReferenceLabel", { version: pinNo })');
    expect(s1BannerSrc).toContain('t("affectedVersionLabel", { version: a.s1_sizing_version_id })');
    const pinningViewsSrc = readFileSync(join(ROOT, "app/web-next/components/stages/market/PinningViews.tsx"), "utf8");
    expect(pinningViewsSrc).toContain('ts("growth.growthGapText", {');
    expect(pinningViewsSrc).toContain('ts("growth.baseMismatchText", {');
    expect(pinningViewsSrc).toContain("gap: `");
    expect(pinningViewsSrc).toContain("difference: `");
    const gateSequenceTestSrc = readFileSync(join(ROOT, "tests/unit/gate-sequence-view.test.ts"), "utf8");
    expect(gateSequenceTestSrc).toContain('.replace("{blockerGate}"');
    expect(gateSequenceTestSrc).toContain('.replace("{gate}"');
    const capabilityLinkageSrc = readFileSync(join(ROOT, "tests/unit/capability-linkage.test.ts"), "utf8");
    expect(capabilityLinkageSrc).toContain("values?.entities");
    expect(capabilityLinkageSrc).not.toContain("values?.p1");
  });

  test("representative migrated admin, pages, components, stages and small-namespace keys render in ko and en", () => {
    expect(renderIcuMessage(EN["admin.connectedApps.userCount"] as string, "en", { count: 1 })).toBe("1 user");
    expect(renderIcuMessage(EN["admin.connectedApps.userCount"] as string, "en", { count: 2 })).toBe("2 users");
    expect(renderIcuMessage(KO["admin.connectedApps.userCount"] as string, "ko", { count: 1 })).toBe("1명");

    expect(
      renderIcuMessage(EN["admin.connectedApps.stoppedToast"] as string, "en", { app: "Demo", connections: 1 }),
    ).toBe("Stopped ‘Demo’. 1 connection revoked.");
    expect(
      renderIcuMessage(EN["admin.connectedApps.stoppedToast"] as string, "en", { app: "Demo", connections: 2 }),
    ).toBe("Stopped ‘Demo’. 2 connections revoked.");
    expect(
      renderIcuMessage(KO["admin.connectedApps.stoppedToast"] as string, "ko", { app: "Demo", connections: 2 }),
    ).toBe("‘Demo’ 앱을 중단했습니다. 2개 연결이 해지되었습니다");

    expect(
      renderIcuMessage(EN["admin.glossarySection.dupItem"] as string, "en", {
        field: "name",
        value: "X",
        term: "alpha",
        entryField: "alias",
      }),
    ).toBe("name ‘X’ matches the alias of existing term ‘alpha’");
    expect(
      renderIcuMessage(KO["admin.glossarySection.dupItem"] as string, "ko", {
        field: "name",
        value: "X",
        term: "alpha",
        entryField: "alias",
      }),
    ).toBe("name ‘X’ — 기존 용어 ‘alpha’의 alias와 같습니다");

    expect(
      renderIcuMessage(EN["admin.ops.policySummary"] as string, "en", {
        basis: "created_at",
        months: 24,
        handling: "archive",
      }),
    ).toBe("archive after 24 months, counted from created_at");
    expect(renderIcuMessage(KO["admin.sourceDomains.errDomainInvalid"] as string, "ko", { domain: "bad domain" })).toBe(
      "도메인 형식이 올바르지 않습니다: bad domain",
    );
    expect(renderIcuMessage(KO["admin.ops.runNowLanded"] as string, "ko", { at: "2026-12-17 10:00" })).toBe(
      "실행이 기록되었습니다 (2026-12-17 10:00).",
    );

    expect(
      renderIcuMessage(EN["pages.flows.dryRunSession.createdValue"] as string, "en", {
        createdAt: "2026-12-17 10:00",
        createdBy: "Mina",
      }),
    ).toBe("2026-12-17 10:00 · by Mina");
    expect(
      renderIcuMessage(KO["pages.flows.dryRunSession.createdValue"] as string, "ko", {
        createdAt: "2026-12-17 10:00",
        createdBy: "Mina",
      }),
    ).toBe("2026-12-17 10:00 · Mina 님 작성");
    expect(renderIcuMessage(EN["pages.flows.dryRunSession.ledgerLine"] as string, "en", { calls: 1, runs: 2 })).toBe(
      "1 LLM call · 2 runs",
    );
    expect(renderIcuMessage(KO["pages.flows.dryRunSession.ledgerLine"] as string, "ko", { calls: 2, runs: 1 })).toBe(
      "LLM 호출 2회 · 런 1회",
    );
    expect(renderIcuMessage(EN["pages.flows.graph.markers.detailsSummary"] as string, "en", { count: 2 })).toBe(
      "2 marker notes",
    );
    expect(renderIcuMessage(KO["pages.flows.graph.markers.detailsSummary"] as string, "ko", { count: 2 })).toBe(
      "마커 해설 2건",
    );
    expect(renderIcuMessage(EN["pages.dealOverview.completionProgress"] as string, "en", { total: 5, done: 2 })).toBe(
      "2 of 5 complete",
    );
    expect(renderIcuMessage(KO["pages.dealOverview.completionProgress"] as string, "ko", { total: 5, done: 2 })).toBe(
      "5개 중 2개 완료",
    );
    expect(renderIcuMessage(EN["pages.connectedApps.slotsRemaining"] as string, "en", { remaining: 2, limit: 3 })).toBe(
      "2 of 3 active token slots remaining.",
    );
    expect(renderIcuMessage(KO["pages.connectedApps.slotsRemaining"] as string, "ko", { remaining: 2, limit: 3 })).toBe(
      "사용 중인 토큰 한도 3개 중 2개를 더 발급할 수 있습니다.",
    );
    expect(renderIcuMessage(EN["pages.deals.loadMore"] as string, "en", { remaining: 2 })).toBe("Show more (2 left)");
    expect(renderIcuMessage(KO["pages.deals.loadMore"] as string, "ko", { remaining: 2 })).toBe("더 보기 (2건 남음)");

    expect(renderIcuMessage(EN["components.capabilityJudgement.editor.p1ItemS"] as string, "en", { count: 2 })).toBe(
      " (2 items)",
    );
    expect(renderIcuMessage(KO["components.capabilityJudgement.editor.p1ItemS"] as string, "ko", { count: 2 })).toBe(
      " (2건)",
    );
    expect(
      renderIcuMessage(EN["components.capabilityJudgement.dialog.p1PerCycleWindowP2"] as string, "en", {
        cost: 100,
        window: 3,
      }),
    ).toBe("100 per cycle × window 3 yr");
    expect(
      renderIcuMessage(KO["components.capabilityJudgement.dialog.p1PerCycleWindowP2"] as string, "ko", {
        cost: 100,
        window: 3,
      }),
    ).toBe("주기당 100 × 창구 3년");
    expect(
      renderIcuMessage(EN["components.capabilityJudgement.heldDialog.existingHoldingEntitiesP1"] as string, "en", {
        entities: "A, B",
      }),
    ).toBe("Existing holding entities: A, B");
    expect(
      renderIcuMessage(KO["components.capabilityJudgement.heldDialog.existingHoldingEntitiesP1"] as string, "ko", {
        entities: "A, B",
      }),
    ).toBe("기존 보유 주체: A, B");
    expect(
      renderIcuMessage(EN["components.entryMarketContext.strip.s1AnchorVP1P2"] as string, "en", {
        version: 2,
        anchor: "1,000",
        unit: " M",
      }),
    ).toBe(" (S1 anchor v2: 1,000 M)");
    expect(
      renderIcuMessage(KO["components.entryMarketContext.strip.s1AnchorVP1P2"] as string, "ko", {
        version: 2,
        anchor: "1,000",
        unit: " M",
      }),
    ).toBe(" (S1 앵커 v2: 1,000 M)");
    expect(
      renderIcuMessage(EN["components.financialAnalysis.panel.p1HundredMillions"] as string, "en", { value: "12" }),
    ).toBe("12 ×100M");
    expect(
      renderIcuMessage(KO["components.financialAnalysis.panel.p1HundredMillions"] as string, "ko", { value: "12" }),
    ).toBe("12억");
    expect(
      renderIcuMessage(EN["components.gateDecision.panel.recordedTheP1P2Decision"] as string, "en", {
        gate: "Pre-FS",
        decision: "GO",
      }),
    ).toBe("Recorded the Pre-FS GO decision.");
    expect(
      renderIcuMessage(KO["components.gateDecision.panel.recordedTheP1P2Decision"] as string, "ko", {
        gate: "Pre-FS",
        decision: "GO",
      }),
    ).toBe("Pre-FS GO 결정을 기록했습니다.");
    expect(
      renderIcuMessage(EN["components.ourCompany.membersPanel.p2OfP1AffiliatesAnalyzed"] as string, "en", {
        total: 5,
        analyzed: 3,
        lastDate: "2026-12-17",
      }),
    ).toBe("3 of 5 affiliates analyzed · latest analysis 2026-12-17");
    expect(
      renderIcuMessage(KO["components.ourCompany.membersPanel.p2OfP1AffiliatesAnalyzed"] as string, "ko", {
        total: 5,
        analyzed: 3,
        lastDate: "2026-12-17",
      }),
    ).toBe("계열사 5개 중 3개 분석 · 최근 분석 2026-12-17");
    expect(
      renderIcuMessage(EN["components.ourCompany.useOurGroups.p1IsMissingItsDart"] as string, "en", {
        company: "Demo",
      }),
    ).toBe('"Demo" is missing its DART ID');
    expect(
      renderIcuMessage(KO["components.ourCompany.useOurGroups.p1IsMissingItsDart"] as string, "ko", {
        company: "Demo",
      }),
    ).toBe('"Demo" DART 고유번호 미입력');
    expect(
      renderIcuMessage(EN["components.s5Linkage.sourceRatio"] as string, "en", {
        opex: "60.00%",
        capex: "10.00%",
        initial: "50.00%",
      }),
    ).toBe(
      "Not linked to S5 — no plan to import into S5, so ratio estimation is used (opex 60.00%, capex 10.00%, year-0 = 50.00% of revenue)",
    );
    expect(
      renderIcuMessage(KO["components.s5Linkage.sourceRatio"] as string, "ko", {
        opex: "60.00%",
        capex: "10.00%",
        initial: "50.00%",
      }),
    ).toBe(
      "S5와 연결 안 됨 — S5에 가져올 계획이 없어 비율 추정을 사용합니다 (운영비 60.00%, 설비투자 10.00%, year-0 = 매출의 50.00%)",
    );
    expect(
      renderIcuMessage(EN["components.targetScope.editor.segmentNotInPinnedVersion"] as string, "en", {
        version: "v3",
        segments: "A, B",
      }),
    ).toBe("Segments missing from this version (v3): A, B — please select again.");
    expect(
      renderIcuMessage(KO["components.targetScope.editor.segmentNotInPinnedVersion"] as string, "ko", {
        version: "v3",
        segments: "A, B",
      }),
    ).toBe("이 버전(v3)에 없는 세그먼트: A, B — 다시 선택하세요.");
    expect(
      renderIcuMessage(EN["components.brownfieldTarget.evalTab.judgedCountLabel"] as string, "en", {
        judged: 2,
        total: 5,
      }),
    ).toBe("(2/5 items judged)");
    expect(
      renderIcuMessage(KO["components.brownfieldTarget.evalTab.judgedCountLabel"] as string, "ko", {
        judged: 2,
        total: 5,
      }),
    ).toBe("(판정 2/5 항목)");
    expect(
      renderIcuMessage(EN["components.brownfieldTarget.precheckTab.confirmedChipTitle"] as string, "en", {
        assessed: 3,
        total: 5,
      }),
    ).toBe("Confirmed verdicts 3/5");
    expect(
      renderIcuMessage(KO["components.brownfieldTarget.precheckTab.confirmedChipTitle"] as string, "ko", {
        assessed: 3,
        total: 5,
      }),
    ).toBe("확정 판정 3/5");
    expect(
      renderIcuMessage(EN["components.driverLinks.attachSelectAria"] as string, "en", { opportunity: "Opp" }),
    ).toBe("Select an S1 driver to link to opportunity Opp");
    expect(
      renderIcuMessage(KO["components.driverLinks.attachSelectAria"] as string, "ko", { opportunity: "Opp" }),
    ).toBe("기회 Opp에 연결할 S1 드라이버 선택");
    expect(
      renderIcuMessage(EN["components.entryMarketDerivationPanel.segmentRemapAppliedP1P2P3P4"] as string, "en", {
        fromVersion: "v1",
        toVersion: "v2",
        appliedAt: "2026-12-17",
        appliedBy: "Mina",
      }),
    ).toBe("Stored references were moved by a segment-axis mapping (v1 → v2) — applied 2026-12-17 by Mina.");
    expect(
      renderIcuMessage(KO["components.entryMarketDerivationPanel.segmentRemapAppliedP1P2P3P4"] as string, "ko", {
        fromVersion: "v1",
        toVersion: "v2",
        appliedAt: "2026-12-17",
        appliedBy: "Mina",
      }),
    ).toBe("저장된 참조를 축 사상(v1 → v2)으로 옮겼습니다 — 2026-12-17 적용, Mina.");
    expect(
      renderIcuMessage(EN["components.segmentRemapDialog.appliedP1P2"] as string, "en", {
        references: 1,
        opportunities: 2,
      }),
    ).toBe("Moved 1 stored reference — 2 opportunities.");
    expect(
      renderIcuMessage(KO["components.segmentRemapDialog.appliedP1P2"] as string, "ko", {
        references: 2,
        opportunities: 1,
      }),
    ).toBe("저장된 참조 2건을 옮겼습니다 — 기회 1건.");
    expect(EN["components.capabilityAttainability.panel.selectedTargetP1"]).toBe(" (selected target: {target})");
    expect(KO["components.capabilityAttainability.panel.selectedTargetP1"]).toBe(" (선정 대상: {target})");

    expect(EN["stages.s5.stage.p1ItemSSavedTotal"] as string).toContain("{count, plural");
    expect(renderIcuMessage(EN["stages.s5.stage.p1ItemSSavedTotal"] as string, "en", { count: 1, total: "10" })).toBe(
      "1 item saved · total 10",
    );
    expect(renderIcuMessage(EN["stages.s5.stage.p1ItemSSavedTotal"] as string, "en", { count: 2, total: "10" })).toBe(
      "2 items saved · total 10",
    );
    expect(renderIcuMessage(KO["stages.s5.stage.p1ItemSSavedTotal"] as string, "ko", { count: 2, total: "10" })).toBe(
      "2건 저장 · 합계 10",
    );
    expect(
      renderIcuMessage(EN["stages.s1.sizingCharts.regionPriorConflictHead"] as string, "en", {
        prior: "Source A",
        conflict: "Source B",
        gap: "3.0",
      }),
    ).toBe(
      "Sources in conflict — Source A and Source B differ by 3.0pp on a region; Source A used, pending human adjudication",
    );
    expect(
      renderIcuMessage(KO["stages.s1.sizingCharts.regionPriorConflictHead"] as string, "ko", {
        prior: "출처 A",
        conflict: "출처 B",
        gap: "3.0",
      }),
    ).toBe("복수 근거 불일치 — 출처 A와 출처 B가 권역에서 3.0%p 어긋남. 출처 A를 채택했고 사람 판정 대기");
    expect(
      renderIcuMessage(EN["stages.s3.synergyScoreEvidence.computedFromTheDartRatios"] as string, "en", {
        base: "50",
        debtFloor: "200%",
        debtSlope: "0.5",
        debtMax: "20",
        roeSlope: "4",
        roeContribution: "10%",
        marginSlope: "2",
        marginContribution: "20%",
      }),
    ).toBe(
      "Computed from the latest-year DART ratios — starts from a base of 50 points, deducts ×200% per point of debt ratio above 0.5 (capped at −20), adds ROE ×4 weighted 10% and operating margin ×2 weighted 20%, clamped to 0–100.",
    );
    expect(
      renderIcuMessage(KO["stages.s3.synergyScoreEvidence.computedFromTheDartRatios"] as string, "ko", {
        base: "50",
        debtFloor: "200%",
        debtSlope: "0.5",
        debtMax: "20",
        roeSlope: "4",
        roeContribution: "10%",
        marginSlope: "2",
        marginContribution: "20%",
      }),
    ).toBe(
      "최신 연도 DART 비율로 계산 — 기본 50점에서 시작해 부채비율 200% 초과분에 ×0.5 감점(최대 −20), ROE ×4의 10%과 영업이익률 ×2의 20%을 가산, 0-100으로 잘라냅니다.",
    );
    expect(
      renderIcuMessage(EN["stages.s2.stage.p1OpportunityIesDiscoveredP2"] as string, "en", {
        count: 2,
        source: "AI",
        detail: ": A, B",
      }),
    ).toBe("2 opportunity(ies) discovered (AI: A, B). Opportunity and risk factors were derived too.");
    expect(renderIcuMessage(EN["stages.s4.decisionTab.totalP130"] as string, "en", { score: 2.5 })).toBe(
      "Total 2.5 / 3.0 · ",
    );
    expect(
      renderIcuMessage(KO["stages.s4.evalTab.draftSavedP1"] as string, "ko", { savedAt: "2026-12-17 10:00" }),
    ).toBe("초안 저장됨 · 2026-12-17 10:00 · ");
    expect(renderIcuMessage(EN["stages.s67.shortlistSection.p1ItemS"] as string, "en", { count: 1 })).toBe(" (1 item)");
    expect(renderIcuMessage(EN["stages.s67.shortlistSection.p1ItemS"] as string, "en", { count: 2 })).toBe(
      " (2 items)",
    );
    expect(renderIcuMessage(KO["stages.s67.shortlistSection.p1ItemS"] as string, "ko", { count: 2 })).toBe(" (2건)");
    expect(
      renderIcuMessage(EN["stages.s67.shortlistSection.p1UnconfirmedProposalSIncluded"] as string, "en", { count: 2 }),
    ).toBe(" (2 unconfirmed proposals included)");
    expect(
      renderIcuMessage(KO["stages.s67.shortlistSection.p1UnconfirmedProposalSIncluded"] as string, "ko", { count: 2 }),
    ).toBe(" (미확정 제안 2건 포함)");
    expect(
      renderIcuMessage(EN["stages.s67.shortlistSection.p1ProceedAsAProject"] as string, "en", { opportunity: "Demo" }),
    ).toBe("Demo — proceed as a project (after target selection approval, S7 → S8)");
    expect(
      renderIcuMessage(KO["stages.s67.shortlistSection.p1ProceedAsAProject"] as string, "ko", { opportunity: "Demo" }),
    ).toBe("Demo — 프로젝트로 추진 (대상 선정 승인 이후, S7 → S8)");
    expect(
      renderIcuMessage(EN["stages.s67.shortlistSection.nineItemJudgementP1P2P3P4P5"] as string, "en", {
        assessed: 2,
        total: 5,
        unconfirmed: " · U",
        unjudged: " · R",
        unmet: " · F",
      }),
    ).toBe("9-item judgement 2/5 · U · R · F");
    expect(
      renderIcuMessage(KO["stages.s67.shortlistSection.nineItemJudgementP1P2P3P4P5"] as string, "ko", {
        assessed: 2,
        total: 5,
        unconfirmed: " · U",
        unjudged: " · R",
        unmet: " · F",
      }),
    ).toBe("9개 항목 판정 2/5 · U · R · F");
    expect(
      renderIcuMessage(EN["stages.s67.shortlistSection.p1P2"] as string, "en", { item: "Text", required: " (req)" }),
    ).toBe("Text (req)");
    expect(renderIcuMessage(EN["stages.s8.stage.deleteBusinessCaseTargetP1"] as string, "en", { target: "Demo" })).toBe(
      "Delete Business Case — target: Demo",
    );
    expect(renderIcuMessage(KO["stages.s8.stage.deleteBusinessCaseTargetP1"] as string, "ko", { target: "Demo" })).toBe(
      "Business Case 삭제 — 대상: Demo",
    );
    expect(renderIcuMessage(KO["stages.s8.stage.p1Adopt"] as string, "ko", { row: "a · b" })).toBe("a · b 채택");
    expect(renderIcuMessage(EN["stages.s8.stage.p1Adopt"] as string, "en", { row: "a · b" })).toBe("a · b adopt");
    expect(
      renderIcuMessage(EN["stages.s8.stage.unreferencedP1CaseSAre"] as string, "en", {
        unreferenced: 1,
        referenced: 2,
      }),
    ).toBe(
      "Unreferenced 1 case is deleted (with audit records); 2 cases referenced are archived, not deleted. Models with a target are untouched.",
    );
    expect(
      renderIcuMessage(EN["stages.s8.stage.unreferencedP1CaseSAre"] as string, "en", {
        unreferenced: 2,
        referenced: 1,
      }),
    ).toBe(
      "Unreferenced 2 cases are deleted (with audit records); 1 referenced case is archived, not deleted. Models with a target are untouched.",
    );
    expect(
      renderIcuMessage(KO["stages.s8.stage.unreferencedP1CaseSAre"] as string, "ko", {
        unreferenced: 2,
        referenced: 1,
      }),
    ).toBe(
      "미참조 2건은 삭제(감사 기록 포함), 채택·게이트 근거로 참조된 1건은 삭제하지 않고 보관합니다. 대상이 지정된 모델은 건드리지 않습니다.",
    );
    expect(
      renderIcuMessage(EN["stages.s8.goalsPanel.p1BasisP2"] as string, "en", { source: "Market", value: "10%" }),
    ).toBe("Market 10%");
    expect(
      renderIcuMessage(KO["stages.s8.goalAttainment.p1MetP2MissedP3"] as string, "ko", {
        header: "Case A",
        met: 2,
        missed: 1,
        indeterminate: 0,
        manual: 1,
      }),
    ).toBe("Case A: 충족 2 · 미달 1 · 판정불가 0 · 수동 확인 1");
    expect(renderIcuMessage(EN["stages.s8.wacc.betaPanel.collectDone"] as string, "en", { count: 1 })).toBe(
      "Collection finished. 1 observation recorded.",
    );
    expect(renderIcuMessage(EN["stages.s8.wacc.betaPanel.collectDone"] as string, "en", { count: 2 })).toBe(
      "Collection finished. 2 observations recorded.",
    );
    expect(renderIcuMessage(KO["stages.s8.wacc.betaPanel.collectDone"] as string, "ko", { count: 2 })).toBe(
      "수집을 마쳤습니다. 관측치 2건을 기록했습니다.",
    );
    expect(renderIcuMessage(EN["stages.s8.wacc.waccPanel.savedWithWarningsP1"] as string, "en", { count: 1 })).toBe(
      "1 warning needs your review — see the status badge above.",
    );
    expect(renderIcuMessage(EN["stages.s8.wacc.waccPanel.savedWithWarningsP1"] as string, "en", { count: 2 })).toBe(
      "2 warnings need your review — see the status badge above.",
    );
    expect(renderIcuMessage(KO["stages.s8.wacc.waccPanel.savedWithWarningsP1"] as string, "ko", { count: 2 })).toBe(
      "검토가 필요한 경고 2건이 있습니다. 위쪽 상태 표시에서 확인하세요.",
    );
    expect(
      renderIcuMessage(EN["stages.s8.wacc.waccPanel.regressionP1P2DaysP3"] as string, "en", {
        r2: "0.85",
        days: "250",
        start: "2025-01-01",
        end: "2025-12-31",
      }),
    ).toBe("Time-series regression · R² 0.85 · 250 days (2025-01-01~2025-12-31)");
    expect(
      renderIcuMessage(KO["stages.s8.wacc.waccPanel.regressionP1P2DaysP3"] as string, "ko", {
        r2: "0.85",
        days: "250",
        start: "2025-01-01",
        end: "2025-12-31",
      }),
    ).toBe("시계열 회귀 · R² 0.85 · 250일 (2025-01-01~2025-12-31)");
    expect(
      renderIcuMessage(EN["stages.s8.wacc.waccPanel.savedRunP1P2"] as string, "en", {
        run: "r1",
        note: " — variance noted",
      }),
    ).toBe("Saved — run r1 — variance noted");
    expect(
      renderIcuMessage(EN["stages.s8.valuationMethodology.marketBasisGrowthSourceComparison"] as string, "en", {
        marketGrowth: "6.0",
        marketSource: "Market A",
        pastGrowth: "4.0",
        pastSource: "Past B",
      }),
    ).toBe(
      'The market basis\'s 6.0 comes from "Market A", and the past basis\'s 4.0 from "Past B". To change the growth assumption, use the growth rate override (bc.growth_override) in the parameters tab.',
    );
    expect(
      renderIcuMessage(EN["stages.s8.targetCostingPanel.filledInPriceP1P2"] as string, "en", {
        price: "1,000",
        currency: "KRW",
        unit: "EA",
        source: "Quote",
      }),
    ).toBe("Filled in price 1,000 KRW/EA — source: Quote. Confirm by saving.");

    expect(
      renderIcuMessage(EN["stages.s9.capabilityDdTab.p1Judgement"] as string, "en", { capability: "Data access" }),
    ).toBe("Data access judgement");
    expect(
      renderIcuMessage(KO["stages.s9.capabilityDdTab.p1Judgement"] as string, "ko", { capability: "데이터 접근" }),
    ).toBe("데이터 접근 판정");
    expect(
      renderIcuMessage(EN["stages.s9.stage.pendingP1UnjudgedP2Unmet"] as string, "en", {
        pending: 2,
        unjudged: 1,
        unmet: 0,
      }),
    ).toBe("○ pending 2 · unjudged 1 · ✕ unmet required 0");
    expect(
      renderIcuMessage(KO["stages.s9.stage.pendingP1UnjudgedP2Unmet"] as string, "ko", {
        pending: 2,
        unjudged: 1,
        unmet: 0,
      }),
    ).toBe("○ 대기 2건 · 미판정 1건 · ✕ 필수 미충족 0건");
    expect(renderIcuMessage(EN["stages.s9.stage.p1Checklist"] as string, "en", { domain: "Market" })).toBe(
      "Market checklist",
    );
    expect(renderIcuMessage(KO["stages.s9.stage.p1Checklist"] as string, "ko", { domain: "시장" })).toBe(
      "시장 체크리스트",
    );
    expect(
      renderIcuMessage(EN["stages.s10.capexTranche.executionStageP1P2"] as string, "en", {
        stage: 2,
        action: "Request execution",
      }),
    ).toBe("Execution stage 2 — Request execution");
    expect(
      renderIcuMessage(KO["stages.s10.capexTranche.executionStageP1P2"] as string, "ko", {
        stage: 2,
        action: "집행 요청",
      }),
    ).toBe("집행 단계 2 — 집행 요청");
    expect(
      renderIcuMessage(EN["stages.s10.establishmentMode.p1P2P3ThisChange"] as string, "en", {
        from: "New entity",
        to: "Business unit",
        warning: "Warning.",
      }),
    ).toBe("New entity → Business unit. Warning. This change is audit-logged with a reason.");
    expect(
      renderIcuMessage(KO["stages.s10.establishmentMode.p1P2P3ThisChange"] as string, "ko", {
        from: "신규 법인",
        to: "사업부",
        warning: "경고.",
      }),
    ).toBe("신규 법인 → 사업부. 경고. 이 변경은 사유와 함께 감사 기록에 남습니다.");
    expect(
      renderIcuMessage(EN["stages.s10.stage.s10P1P2ReviewFunding"] as string, "en", {
        heading: "Establishment structure",
        form: "New division form",
      }),
    ).toBe("Establishment structure — New division form, four-axis review, funding, execution stages");
    expect(
      renderIcuMessage(KO["stages.s10.stage.s10P1P2ReviewFunding"] as string, "ko", {
        heading: "설립 구조",
        form: "신규 사업부 양식",
      }),
    ).toBe("설립 구조 — 신규 사업부 양식·4축 검토·자금조달·집행 단계");
    expect(renderIcuMessage(EN["stages.s11.baselineConfirm.p1ItemSStillNeed"] as string, "en", { count: 1 })).toBe(
      "1 item still needs confirmation evidence.",
    );
    expect(renderIcuMessage(EN["stages.s11.baselineConfirm.p1ItemSStillNeed"] as string, "en", { count: 2 })).toBe(
      "2 items still need confirmation evidence.",
    );
    expect(renderIcuMessage(KO["stages.s11.baselineConfirm.p1ItemSStillNeed"] as string, "ko", { count: 2 })).toBe(
      "확인 근거가 필요한 항목이 2건 남았습니다.",
    );
    expect(
      renderIcuMessage(EN["stages.s11.establishment.recordedEstablishmentExecutionStepP1"] as string, "en", {
        step: 2,
        status: "Done",
      }),
    ).toBe("Recorded establishment execution step 2 status as Done.");
    expect(
      renderIcuMessage(KO["stages.s11.establishment.recordedEstablishmentExecutionStepP1"] as string, "ko", {
        step: 2,
        status: "완료",
      }),
    ).toBe("설립 실행 2단계 상태를 완료(으)로 기록했습니다.");
    expect(
      renderIcuMessage(EN["stages.s11.executionBaseline.removesItemP2OfP1"] as string, "en", {
        title: "Permit milestones",
        index: 2,
        note: " (previous confirmation cleared)",
      }),
    ).toBe(
      "Removes item #2 of Permit milestones from the list and records a new baseline entry. (previous confirmation cleared)",
    );
    expect(
      renderIcuMessage(KO["stages.s11.executionBaseline.removesItemP2OfP1"] as string, "ko", {
        title: "인허가 마일스톤",
        index: 2,
        note: " (이전 확정 해제)",
      }),
    ).toBe("인허가 마일스톤의 2번째 항목을 목록에서 제거하고 기준선 기록을 새로 남깁니다. (이전 확정 해제)");
    expect(
      renderIcuMessage(EN["stages.s11.executionBaseline.p1P2ItemS"] as string, "en", {
        message: "Open findings",
        count: 1,
      }),
    ).toBe("Open findings (1 item)");
    expect(
      renderIcuMessage(EN["stages.s11.executionBaseline.p1P2ItemS"] as string, "en", {
        message: "Open findings",
        count: 2,
      }),
    ).toBe("Open findings (2 items)");
    expect(
      renderIcuMessage(KO["stages.s11.executionBaseline.p1P2ItemS"] as string, "ko", {
        message: "미해소 소견",
        count: 2,
      }),
    ).toBe("미해소 소견 (2건)");
    expect(
      renderIcuMessage(EN["stages.s11.executionBaseline.verdictDiffChip"] as string, "en", { difference: "5" }),
    ).toBe("▲ Mismatch — difference 5 KRW millions");
    expect(
      renderIcuMessage(KO["stages.s11.executionBaseline.verdictDiffChip"] as string, "ko", { difference: "5" }),
    ).toBe("▲ 불일치 — 차이 5 백만 KRW");
    expect(
      renderIcuMessage(EN["stages.s11.executionBaseline.rowLink"] as string, "en", {
        gates: "G1",
        source: "Registry",
      }),
    ).toBe("G1 · Source: Registry");
    expect(
      renderIcuMessage(KO["stages.s11.executionBaseline.rowLink"] as string, "ko", {
        gates: "G1",
        source: "등기부",
      }),
    ).toBe("G1 · 출처: 등기부");
    expect(
      renderIcuMessage(EN["stages.s11.stage.p1JudgementSPendingP2"] as string, "en", {
        total: 2,
        pending: 1,
        unjudged: 1,
        unmet: 0,
      }),
    ).toBe("2 judgements · pending 1 · unjudged 1 · unmet required 0");
    expect(
      renderIcuMessage(EN["stages.s11.stage.p1JudgementSPendingP2"] as string, "en", {
        total: 1,
        pending: 0,
        unjudged: 0,
        unmet: 0,
      }),
    ).toBe("1 judgement · pending 0 · unjudged 0 · unmet required 0");
    expect(
      renderIcuMessage(KO["stages.s11.stage.p1JudgementSPendingP2"] as string, "ko", {
        total: 2,
        pending: 1,
        unjudged: 1,
        unmet: 0,
      }),
    ).toBe("판정 2건 · 대기 1건 · 미판정 1건 · 필수 미충족 0건");
    expect(
      renderIcuMessage(EN["stages.s11.stepsPanel.p1Judgement"] as string, "en", { criterion: "Kill criterion" }),
    ).toBe("Kill criterion judgement");
    expect(renderIcuMessage(KO["stages.s11.stepsPanel.p1Judgement"] as string, "ko", { criterion: "킬 기준" })).toBe(
      "킬 기준 판정",
    );
    expect(
      renderIcuMessage(EN["stages.s12.policyMigration.failedToRecordP1"] as string, "en", { error: "Server error" }),
    ).toBe("Failed to record. Server error");
    expect(
      renderIcuMessage(KO["stages.s12.postManagement.p1P2QuartersSustained"] as string, "ko", {
        rate: "12.5%",
        quarters: 2,
      }),
    ).toBe("12.5% (2분기 지속)");
    expect(
      renderIcuMessage(EN["stages.s12.postManagement.p1P2QuartersSustained"] as string, "en", {
        rate: "12.5%",
        quarters: 2,
      }),
    ).toBe("12.5% (2 quarters sustained)");
    expect(
      renderIcuMessage(EN["stages.s12.postManagement.recordedP2MeasurementSFor"] as string, "en", {
        cycle: "2026-Q4",
        count: 1,
      }),
    ).toBe(
      "Recorded 1 measurement for cycle 2026-Q4. Values vs targets are reference evidence; the judgement is a person's.",
    );
    expect(
      renderIcuMessage(KO["stages.s12.postManagement.recordedP2MeasurementSFor"] as string, "ko", {
        cycle: "2026-Q4",
        count: 2,
      }),
    ).toBe("2026-Q4 주기의 측정 2건을 기록했습니다. 목표 대비 값은 참고 증적이며 판정은 사람이 합니다.");
    expect(
      renderIcuMessage(EN["stages.s12.stage.latestCycleP1P2"] as string, "en", {
        cycle: "2026-Q4",
        source: "automatic",
      }),
    ).toBe("● latest cycle 2026-Q4 (automatic)");
    expect(
      renderIcuMessage(KO["stages.s12.stage.latestCycleP1P2"] as string, "ko", {
        cycle: "2026-Q4",
        source: "자동 해석",
      }),
    ).toBe("● 최신 주기 2026-Q4 (자동 해석)");

    expect(renderIcuMessage(EN["s1Reference.baseLabel"] as string, "en", { version: 3 })).toBe("Based on S1 v3");
    expect(renderIcuMessage(KO["s1Reference.baseLabel"] as string, "ko", { version: 3 })).toBe("S1 v3 기준");
    expect(renderIcuMessage(EN["s1Reference.derivedLatestLabel"] as string, "en", { version: 2 })).toBe(
      "Latest version reference (unpinned) v2",
    );
    expect(renderIcuMessage(KO["s1Reference.nameFallbackLabel"] as string, "ko", { version: 2 })).toBe(
      "산업 명칭 기반 참고 버전 v2",
    );
    expect(renderIcuMessage(EN["market.sizing.growth.growthGapText"] as string, "en", { gap: "+2.5" })).toBe(
      "Growth gap +2.5% (same basis)",
    );
    expect(renderIcuMessage(KO["market.sizing.growth.baseMismatchText"] as string, "ko", { difference: "-1.0" })).toBe(
      "기준 불일치 크기 차이 -1.0% — 성장률 격차로 해석하지 않습니다",
    );
    expect(
      renderIcuMessage(EN["market.sizing.countryData.optionLabel"] as string, "en", {
        name: "South Korea",
        code: "KR",
      }),
    ).toBe("South Korea (KR)");
    expect(
      renderIcuMessage(KO["market.sizing.countryData.optionLabel"] as string, "ko", { name: "대한민국", code: "KR" }),
    ).toBe("대한민국 (KR)");
    expect(renderIcuMessage(EN["market.sizing.countryData.fallbackRegion"] as string, "en", { region: "APAC" })).toBe(
      "Region fallback (APAC)",
    );
    expect(
      renderIcuMessage(KO["market.sizing.countryData.coverage.registryRelativeValue"] as string, "ko", {
        value: "85.0",
      }),
    ).toBe("레지스트리 기준 85.0%");
    expect(
      renderIcuMessage(EN["common.gate.lockedReason"] as string, "en", {
        blockerGate: "Pre-FS",
        gate: "Group Investment Committee",
      }),
    ).toBe("A Pre-FS GO must be recorded before the Group Investment Committee decision can be recorded.");
    expect(
      renderIcuMessage(KO["common.gate.lockedReason"] as string, "ko", {
        blockerGate: "Pre-FS",
        gate: "그룹 투자심의위원회",
      }),
    ).toBe("Pre-FS GO가 기록된 뒤에 그룹 투자심의위원회 결정을 기록할 수 있습니다.");
    expect(
      renderIcuMessage(EN["common.closureType.hintGraduatedToCore"] as string, "en", {
        transition: "Graduate to core business",
      }),
    ).toBe("The S12 transition decision 'Graduate to core business' and a handoff record are required.");
    expect(
      renderIcuMessage(KO["common.closureType.hintKilledWithLearning"] as string, "ko", {
        transition: "중단 — 학습 내용 회수",
      }),
    ).toBe("S12 전환 결정 '중단 — 학습 내용 회수'와 학습 포착 기록이 있어야 합니다.");
  });
});
