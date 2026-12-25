// @version 1.0.0
import { formatNumber, type Locale } from "./format.ts";
/**
 * Pure view-model for the overseas statement provenance contract (design
 * 2026-12-15-overseas-financial-sourcing §9.2). No React/i18n dependency so it
 * can be unit-tested and rendered by the UI component.
 */

export interface ProvenanceFactViewInput {
  accountCode: string;
  conceptTag: string;
  value: number;
  unitCode: string;
  unitScale: number;
  unitKind: string;
  currency: string;
  accountingStandard: string;
  factOrigin: "stated" | "derived" | string;
  derivation?: unknown;
  derivationNote?: string | null;
  periodStart: string;
  periodEnd: string;
  periodKind: string;
  fiscalYear: number;
  fiscalPeriod?: string | null;
  source: {
    code: string;
    displayName?: string | null;
    tier?: "A" | "B" | "C" | null;
    attribution?: string | null;
  };
  filing: {
    id: string;
    kind: string;
    url: string;
    date: string;
    acceptedAt?: string | null;
  };
  reliabilityGrade?: "A" | "B" | "C" | string;
  verificationState?: string;
  isActive?: boolean;
  stale?: boolean;
  isAmendment?: boolean;
  supersededBy?: string | null;
}

export interface MissingStatementAccountViewInput {
  account_code: string;
  reason_code?: string | null;
  message?: string;
}

export interface ProvenanceRowView {
  key: string;
  accountCode: string;
  conceptTag: string;
  valueDisplay: string;
  currency: string;
  unitCode: string;
  unitScale: number;
  unitDisplay: string;
  unitKind: string;
  accountingStandard: string;
  origin: "stated" | "derived";
  originLabel: "STATED" | "DERIVED";
  derivationTooltip: string | null;
  period: string;
  fiscalYear: number;
  sourceName: string;
  sourceCode: string;
  sourceTier: string | null;
  attribution: string | null;
  filingKind: string;
  filingDate: string;
  filingUrl: string;
  filingId: string;
  reliabilityGrade: string;
  verificationState: string;
  stale: boolean;
  amendmentSuperseded: boolean;
  active: boolean;
}

function scaleLabel(scale: number): string {
  if (!Number.isFinite(scale) || scale <= 1) return "";
  if (scale === 1_000) return "thousands";
  if (scale === 1_000_000) return "millions";
  if (scale === 1_000_000_000) return "billions";
  return `x${scale}`;
}

export function unitDisplay(currency: string, _unitCode: string, unitScale: number): string {
  const s = scaleLabel(unitScale);
  return s ? `${currency} ${s}` : currency;
}

function normalizeOrigin(fact: ProvenanceFactViewInput): "stated" | "derived" {
  return fact.factOrigin === "derived" ? "derived" : "stated";
}

export function derivationText(fact: ProvenanceFactViewInput): string | null {
  if (normalizeOrigin(fact) !== "derived") return null;
  if (fact.derivationNote) return fact.derivationNote;
  const d = fact.derivation as { formula?: unknown; op?: unknown } | null | undefined;
  if (d && typeof d === "object") {
    const formula = typeof d.formula === "string" ? d.formula : null;
    const op = typeof d.op === "string" ? d.op : null;
    const parts = [formula, op].filter(Boolean);
    if (parts.length > 0) return parts.join(" · ");
  }
  return "derived";
}

export function buildProvenanceRows(
  facts: ProvenanceFactViewInput[],
  locale: Locale | string = "en",
): ProvenanceRowView[] {
  return facts.map((f, index) => {
    const origin = normalizeOrigin(f);
    const unit = unitDisplay(f.currency, f.unitCode, f.unitScale);
    return {
      key: `${f.filing.id}:${f.accountCode}:${f.periodEnd}:${f.factOrigin}:${index}`,
      accountCode: f.accountCode,
      conceptTag: f.conceptTag,
      valueDisplay: `${formatNumber(f.value, locale)} ${unit}`,
      currency: f.currency,
      unitCode: f.unitCode,
      unitScale: f.unitScale,
      unitDisplay: unit,
      unitKind: f.unitKind,
      accountingStandard: f.accountingStandard,
      origin,
      originLabel: origin === "derived" ? "DERIVED" : "STATED",
      derivationTooltip: derivationText(f),
      period: f.periodKind === "instant" ? f.periodEnd : `${f.periodStart}~${f.periodEnd}`,
      fiscalYear: f.fiscalYear,
      sourceName: f.source.displayName ?? f.source.code,
      sourceCode: f.source.code,
      sourceTier: f.source.tier ?? f.reliabilityGrade ?? null,
      attribution: f.source.attribution ?? null,
      filingKind: f.filing.kind,
      filingDate: f.filing.date,
      filingUrl: f.filing.url,
      filingId: f.filing.id,
      reliabilityGrade: f.reliabilityGrade ?? f.source.tier ?? "",
      verificationState: f.verificationState ?? "verified",
      stale: Boolean(f.stale),
      amendmentSuperseded: Boolean(f.supersededBy) || Boolean(f.isAmendment),
      active: f.isActive !== false,
    };
  });
}
