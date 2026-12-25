#!/usr/bin/env bun
/**
 * @version 3.5.0
 *
 * Changelog:
 *   3.5.0 (2026-12-17, ADR-0230 / design 2026-12-16-llm-output-locale §5.4,
 *     §12 row 16) — removes the transitional Hangul allowlist mechanism: the
 *     registry is now unconditionally English-only (no allowlist field,
 *     loader, expiry parsing or bypass). Adds review.ai_second to the
 *     JSON-output machine-bar set. No other validation behavior changes.
 *   3.4.0 (2026-12-17, ADR-0230 / design 2026-12-16-llm-output-locale §5, §12
 *     row 13) — adds `s3.synergy_fa_summary` to the prose-output set and
 *     `s3.capability_holding_check` to the JSON-output machine-bar set. No
 *     other validation behavior changes.
 *   3.3.0 (2026-12-16, ADR-0230 / design 2026-12-16-llm-output-locale §5, §12
 *     row 11) — adds the 4 agent-chain prompts (`agent_chain.*`) to the
 *     JSON-output machine-bar set (ONE-JSON + no-code-fence statement in
 *     # Output contract). No other validation behavior changes.
 *   3.2.0 (2026-12-16, ADR-0230 / design 2026-12-16-llm-output-locale §9.3,
 *     §12 row 8) — localePolicy `fixed:$outputLocale` (a runtime target locale
 *     for translation prompts such as i18n.localize_fields); i18n.localize_fields
 *     joins the JSON-output bar set. Existing fixed:<code> validation unchanged.
 *   3.1.0 (2026-12-16, ADR-0230 / design 2026-12-16-llm-output-locale §10) —
 *     the 5-section skeleton, closed-heading and Hangul machine-bar checks move
 *     to the shared app/web-next/lib/prompt-machine-bar.ts module so the Flow
 *     Console runs the exact same bar over a pm.flow_suggest improvedSystem; no
 *     registry output or validation behavior changes.
 *   3.0.0 (2026-12-16, ADR-0230 / design 2026-12-16-llm-output-locale §5) —
 *     prompt registry v3: entry kinds (prompt / user_template / fragment),
 *     params declarations, localePolicy (request | fixed:<code> |
 *     search_market | none), a tiny template language ({{name}},
 *     {{> fragment.key}}, {{#flag}}...{{/flag}}), template validation
 *     (undeclared/unused params, unknown fragment, cycle, boolean-only
 *     conditionals), the no-Hangul machine bar with a transitional
 *     {key, reason, expires} allowlist (expired fails), and every prompt's
 *     # Language section required to be the _shared.language_directive include
 *     (or the no-narrative note for localePolicy none). Projection gains
 *     TEMPLATES/FRAGMENTS records and the PromptKey/TemplateKey/FragmentKey
 *     unions; 5-section skeleton, closed headings, ONE-JSON and Explanation-
 *     style checks are unchanged.
 *   2.2.0 (2026-11-23, review F-19 / DEC-20261123-01) — adds --check (audit-gate
 *     mode: exit 1 when the projection would change) and wires the generator into
 *     the audit-variant PROJECTION_GENERATORS family. Until now the deep-equality
 *     unit test was the only net and ran CI-unit-only, so a prompts.json edit that
 *     skipped regeneration passed /sync locally and failed late. The validation
 *     and projection logic moves into exported pure functions behind an
 *     import.meta.main guard (no process.exit at import time) so
 *     tests/unit/prompt-registry-projection.test.ts can pin generated-vs-SSOT
 *     equality and byte-stability without executing CLI side effects. Output bytes
 *     and the write-only default mode are unchanged.
 *   2.1.1 (2026-10-26, ADR-0185) — prompt key renames in the registry projection.
 *   2.1.0 (2026-10-25, design addendum §13 / DEC-20261025-05) — SECTION_MARKERS
 *     drops "# Role" (5-section skeleton); NEW hard rule: closed heading
 *     vocabulary — any /^#\s+\S/ heading line outside the 5 markers dies as
 *     "undeclared section marker" (blocks # Role reintroduction and rogue
 *     persona headings).
 *   2.0.0 (2026-10-25, design §5 + Addendum §A) — initial D3 machine bar.
 */
// generate-prompt-registry.ts — prompts/prompts.json SSOT를 런타임 레지스트리로 투영한다.
// agent-registry.generated.ts와 동일한 규율: SSOT는 prompts/prompts.json이고,
// 이 스크립트는 읽어 정적 TS로 내보낼 뿐이다. 문구 수정은 SSOT에서 하고 재생성한다.
//
// Usage: bun scripts/co-newbiz/generate-prompt-registry.ts [--check]
//   --check : exit 1 if the projection would change (audit-gate mode).
//
// Machine bar v3 (design 2026-12-16-llm-output-locale §5.4 + §6.1-§6.2):
//   (a) the 5-section skeleton markers, in order (# Proposal-only disclaimer
//       omittable only for the GATE_UNLINKED set),
//   (e) closed heading vocabulary — a line matching /^#\s+\S/ whose heading
//       text is not one of the 5 markers dies as "undeclared section marker"
//       (no # Role, no persona headings).
//   (f) template language + params validation (undeclared/unused params,
//       unknown fragment, cycle, boolean-only conditionals),
//   (g) kind / parent / localePolicy validation; user_template parent must be a
//       prompt entry,
//   (h) no Hangul anywhere in system/userTemplate/template/fragment text
//       (the transitional allowlist was removed in generator 3.5.0; there is
//       no bypass),
//   (i) every prompt's # Language section is exactly the
//       {{> _shared.language_directive}} include plus optional English extras
//       (or a no-narrative note for localePolicy none),
//   (c) JSON-output prompts state ONE-JSON + no-code-fence in # Output contract,
//   (d) PROSE_OUTPUT (A-3 Tier A) members carry an "Explanation style" clause.
// Advisory (never blocking, ADR-0079/0098 enforcement model): a >25-word
// sentence heuristic prints warns to stderr and exits 0.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  type PromptParamDecl,
  type TemplateFragmentLike,
  validateTemplateEntry,
} from "../../app/web-next/lib/prompt-template.ts";
import {
  GATE_UNLINKED,
  HANGUL_RE,
  SECTION_MARKERS,
  promptMachineBarViolations,
} from "../../app/web-next/lib/prompt-machine-bar.ts";

export type { PromptParamDecl };

export type PromptKind = "prompt" | "user_template" | "fragment";
export type LocalePolicy = "request" | "search_market" | "none" | `fixed:${string}`;

export interface PromptEntry {
  key: string;
  kind?: PromptKind;
  agent?: string | null;
  purpose?: string;
  system?: string;
  userTemplate?: string;
  activity?: string;
  parent?: string;
  template?: string;
  text?: string;
  localePolicy?: string;
  params?: PromptParamDecl[];
}

const SRC = join(import.meta.dir, "..", "..", "app", "web-next", "prompts", "prompts.json");
const OUT = join(import.meta.dir, "..", "..", "app", "web-next", "lib", "prompts.generated.ts");

// ── D3 machine bar ───────────────────────────────────────────────────────────

// Skeleton markers, closed heading vocabulary and gate-unlinked set live in the
// shared prompt-machine-bar module so the console runs the same bar (§10).

/** A-3 Tier A — declared prose/narrative-output keys. Single source of the
 * enumeration (design Addendum §A-2): each member's # Output contract MUST
 * carry an "Explanation style" sub-clause. */
const PROSE_OUTPUT = new Set<string>([
  "s1.sizing_summarize",
  "s8.business_case_prose",
  "committee.position",
  "company_profile.qualitative",
  "company_profile.competitive",
  "s3.synergy_fa_summary",
]);

/** A-3 full exemption — the single router-internal key that is never rendered
 * to a human (design Addendum §A-3). */
const STYLE_EXEMPT = new Set<string>(["pm.query_classify"]);

/** Consumer-verified JSON-output keys (Row 2 verification; consumer file:line
 * per key recorded in the dispatch report). Each member's # Output contract
 * MUST state ONE-JSON output and the no-code-fence rule (design §5.4 (c)).
 * company_profile.qualitative and company_profile.competitive are design-listed
 * Tier A but consumer-verified JSON (company-profile-pipeline.ts JSON.parse) —
 * they carry both the ONE-JSON and the Explanation-style checks. */
const JSON_OUTPUT = new Set<string>([
  "s2.discover",
  "s1.sizing_ask_json",
  "s1.ksic_classify",
  "market.related_candidates",
  "s2.opportunity_factors",
  "company_profile.qualitative",
  "company_profile.competitive",
  "company_profile.crosscheck",
  "company_profile.competitor_web_search",
  "s3.synergy_fa",
  "s3.synergy_synergy",
  "s3.synergy_ic",
  "s3.attractiveness_recommendation",
  "s3.capability_gap_draft",
  "s5.capability_judgement_draft",
  "s5.entry_strategy_draft",
  "opportunity.gate_brief",
  "project.gate_brief",
  "s4.route_recommendation",
  "opportunity.sketch",
  "s5.greenfield_recommendation",
  "s3.capability_holding_check",
  "s6.universe_criteria_draft",
  "s6.target_proposal_web_search",
  "s7.screening_draft",
  "s8.business_case_adoption",
  "s10.deal_structure_recommendation",
  "s9.dd_tailor",
  "s12.monitoring_brief",
  "pm.query_classify",
  "s8.price_evidence",
  "s2.entry_market_draft",
  "s8.ev_band_recommend",
  "s11.integrated_insight",
  "s10.site_regulatory_draft",
  "s11.report_narration",
  "s12.milestone_suggest",
  "pm.flow_suggest",
  "committee.turn",
  "committee.consensus",
  "committee.minutes_turns",
  "i18n.localize_fields",
  "agent_chain.opportunity_factors",
  "agent_chain.attractiveness_view",
  "agent_chain.fit_view",
  "agent_chain.synthesis",
  "review.ai_second",
]);

const LOCALE_POLICY_FIXED_RE = /^fixed:(\$outputLocale|[A-Za-z]{2,3}(?:-[A-Za-z0-9]+)*)$/;
const LANGUAGE_DIRECTIVE_INCLUDE = "{{> _shared.language_directive}}";

export interface ValidatePromptOptions {
  now?: Date;
}

export interface LoadedPromptDoc {
  prompts: PromptEntry[];
}

function loadDoc(): LoadedPromptDoc {
  return JSON.parse(readFileSync(SRC, "utf-8")) as LoadedPromptDoc;
}

interface SectionSlice {
  marker: string;
  body: string;
}

/** Slice a system text into its present sections, in marker order. */
function sliceSections(system: string): SectionSlice[] {
  const found = SECTION_MARKERS.map((marker) => {
    const first = system.indexOf(marker);
    return { marker, first, last: system.lastIndexOf(marker) };
  }).filter((m) => m.first !== -1);
  found.sort((a, b) => a.first - b.first);
  return found.map((m, i) => {
    const start = m.first + m.marker.length;
    const end = i + 1 < found.length ? found[i + 1].first : system.length;
    return { marker: m.marker, body: system.slice(start, end) };
  });
}

/** Advisory sentence-length heuristic (warn-only — ADR-0079/0098 §2.8 advisory
 * enforcement model; the design Addendum §A-1 rules structure linting out of
 * the hard bar). Crude splitter; JSON/meta example lines are skipped. Exported
 * so the unit pin can assert the advisory stays advisory (never throws). */
export function collectSentenceWarnings(key: string, system: string): string[] {
  const warnings: string[] = [];
  for (const rawLine of system.split("\n")) {
    const line = rawLine.trim();
    if (!line || line.startsWith("{") || line.startsWith("}") || line.startsWith("<!--")) continue;
    for (const sentence of line.split(/(?<=[.!?])\s+/)) {
      const words = sentence.trim().split(/\s+/).filter(Boolean);
      if (words.length > 25) {
        warnings.push(
          `  ${key}: ${words.length} words — "${sentence.trim().slice(0, 90)}${sentence.trim().length > 90 ? "…" : ""}"`,
        );
      }
    }
  }
  return warnings;
}

function isValidLocalePolicy(policy: unknown): policy is LocalePolicy {
  if (policy === "request" || policy === "search_market" || policy === "none") return true;
  return typeof policy === "string" && LOCALE_POLICY_FIXED_RE.test(policy);
}

function assertNoHangul(key: string, texts: Array<{ field: string; text: string }>): void {
  for (const { field, text } of texts) {
    const hit = text.match(HANGUL_RE);
    if (hit) {
      const at = text.indexOf(hit[0]);
      throw new Error(
        `prompt-registry: '${key}' ${field} contains Hangul (no Hangul anywhere in the prompt registry): "...${text.slice(Math.max(0, at - 30), at + 30)}...".`,
      );
    }
  }
}

/**
 * D3 machine bar v3 + structural integrity checks over one SSOT document.
 * Throws (never process.exit) so the unit pin can import this without the
 * CLI's process-wide exit semantics; the CLI catch maps the throw back to the
 * same "prompt-registry: ..." stderr line and exit 1.
 * Returns the advisory sentence warnings (never blocking).
 */
export function validatePromptEntries(prompts: PromptEntry[], opts: ValidatePromptOptions = {}): string[] {
  const keys = prompts.map((p) => p.key);
  if (new Set(keys).size !== keys.length) {
    throw new Error(
      `prompt-registry: duplicate prompt keys: ${keys.filter((k, i) => keys.indexOf(k) !== i).join(", ")}`,
    );
  }
  void opts.now;

  const byKey = new Map<string, PromptEntry>();
  for (const p of prompts) byKey.set(p.key, p);

  const fragments: Record<string, TemplateFragmentLike> = {};
  for (const p of prompts) {
    if (!p.key || typeof p.key !== "string") {
      throw new Error(`prompt-registry: incomplete prompt entry: ${String(p.key)}`);
    }
    if (!p.kind || !["prompt", "user_template", "fragment"].includes(p.kind)) {
      throw new Error(
        `prompt-registry: '${p.key}' has invalid or missing kind '${String(p.kind)}' (expected prompt | user_template | fragment).`,
      );
    }
    if (p.kind === "fragment") {
      if (typeof p.text !== "string" || p.text.length === 0) {
        throw new Error(`prompt-registry: fragment '${p.key}' needs a non-empty text.`);
      }
      fragments[p.key] = { key: p.key, text: p.text, params: p.params ?? [] };
    }
  }

  const sentenceWarnings: string[] = [];
  const promptKeys = new Set(prompts.filter((p) => p.kind === "prompt").map((p) => p.key));

  // Fragments: standalone validation first so unknown/cycle errors are clear.
  for (const p of prompts) {
    if (p.kind !== "fragment") continue;
    try {
      validateTemplateEntry({
        label: p.key,
        templates: [p.text as string],
        params: p.params ?? [],
        fragments,
      });
    } catch (e) {
      throw new Error(`prompt-registry: ${e instanceof Error ? e.message : String(e)}`);
    }
    assertNoHangul(p.key, [{ field: "text", text: p.text as string }]);
  }

  for (const p of prompts) {
    if (p.kind === "fragment") continue;

    if (p.kind === "user_template") {
      if (typeof p.parent !== "string" || p.parent.trim() === "") {
        throw new Error(`prompt-registry: user_template '${p.key}' needs a parent prompt key.`);
      }
      if (!promptKeys.has(p.parent)) {
        throw new Error(
          `prompt-registry: user_template '${p.key}' parent '${p.parent}' is not a prompt entry (user_template parents must be prompt entries).`,
        );
      }
      if (typeof p.template !== "string" || p.template.length === 0) {
        throw new Error(`prompt-registry: user_template '${p.key}' needs a non-empty template.`);
      }
      const parent = byKey.get(p.parent) as PromptEntry;
      if (p.localePolicy !== undefined) {
        if (!isValidLocalePolicy(p.localePolicy)) {
          throw new Error(`prompt-registry: user_template '${p.key}' has invalid localePolicy '${p.localePolicy}'.`);
        }
        if (p.localePolicy !== parent.localePolicy) {
          throw new Error(
            `prompt-registry: user_template '${p.key}' localePolicy '${p.localePolicy}' differs from parent '${p.parent}' (${parent.localePolicy}).`,
          );
        }
      }
      const combinedParams = [...(parent.params ?? []), ...(p.params ?? [])];
      try {
        validateTemplateEntry({
          label: p.key,
          templates: [parent.system as string, p.template],
          params: combinedParams,
          fragments,
        });
      } catch (e) {
        throw new Error(`prompt-registry: ${e instanceof Error ? e.message : String(e)}`);
      }
      assertNoHangul(p.key, [
        { field: "system (parent)", text: parent.system as string },
        { field: "template", text: p.template },
      ]);
      continue;
    }

    // kind === "prompt"
    if (!p.purpose || !p.system) {
      throw new Error(`prompt-registry: incomplete prompt entry: ${p.key}`);
    }
    if (!isValidLocalePolicy(p.localePolicy)) {
      throw new Error(
        `prompt-registry: '${p.key}' has invalid or missing localePolicy '${String(p.localePolicy)}' (expected request | fixed:<code> | search_market | none).`,
      );
    }
    const system = p.system;

    // (a)+(e) 5-section skeleton, order and closed heading vocabulary — shared bar.
    const structural = promptMachineBarViolations(system, { gateUnlinked: GATE_UNLINKED.has(p.key) }).filter(
      (v) => v.code !== "hangul",
    );
    if (structural.length > 0) {
      throw new Error(`prompt-registry: '${p.key}' ${structural[0].message}`);
    }

    const slices = sliceSections(system);
    const bodyOf = (marker: string): string => slices.find((s) => s.marker === marker)?.body ?? "";

    // (i) # Language section mechanics.
    const languageBody = bodyOf("# Language");
    const includeCount = languageBody.split(LANGUAGE_DIRECTIVE_INCLUDE).length - 1;
    if (p.localePolicy === "none") {
      if (includeCount > 0) {
        throw new Error(
          `prompt-registry: '${p.key}' has localePolicy none but its # Language section includes the language directive.`,
        );
      }
      if (!/no narrative output/i.test(languageBody)) {
        throw new Error(
          `prompt-registry: '${p.key}' has localePolicy none but its # Language section lacks the no-narrative note.`,
        );
      }
    } else {
      if (includeCount !== 1) {
        throw new Error(
          `prompt-registry: '${p.key}' # Language section must include ${LANGUAGE_DIRECTIVE_INCLUDE} exactly once (found ${includeCount}).`,
        );
      }
      if (!languageBody.trimStart().startsWith(LANGUAGE_DIRECTIVE_INCLUDE)) {
        throw new Error(
          `prompt-registry: '${p.key}' # Language section must start with ${LANGUAGE_DIRECTIVE_INCLUDE}.`,
        );
      }
    }

    // (h) no Hangul anywhere in prompt text (no allowlist path).
    assertNoHangul(p.key, [
      { field: "system", text: system },
      ...(p.userTemplate !== undefined ? [{ field: "userTemplate", text: p.userTemplate }] : []),
    ]);

    // (f)+(g) template language + params validation.
    try {
      validateTemplateEntry({
        label: p.key,
        templates: [system, ...(p.userTemplate !== undefined ? [p.userTemplate] : [])],
        params: p.params ?? [],
        fragments,
      });
    } catch (e) {
      throw new Error(`prompt-registry: ${e instanceof Error ? e.message : String(e)}`);
    }

    // (c) JSON-output prompts pin ONE-JSON + no-code-fence in # Output contract.
    if (JSON_OUTPUT.has(p.key)) {
      const contract = bodyOf("# Output contract");
      if (!/one json/i.test(contract)) {
        throw new Error(
          `prompt-registry: '${p.key}' is a JSON-output prompt but its # Output contract lacks the ONE-JSON statement.`,
        );
      }
      if (!/code fence/i.test(contract)) {
        throw new Error(
          `prompt-registry: '${p.key}' is a JSON-output prompt but its # Output contract lacks the no-code-fence rule.`,
        );
      }
    }

    // (d) Tier A members carry the Explanation style sub-clause.
    if (PROSE_OUTPUT.has(p.key) && !STYLE_EXEMPT.has(p.key)) {
      if (!bodyOf("# Output contract").includes("Explanation style")) {
        throw new Error(
          `prompt-registry: '${p.key}' is a PROSE_OUTPUT (Tier A) member but its # Output contract lacks the 'Explanation style' sub-clause.`,
        );
      }
    }

    sentenceWarnings.push(...collectSentenceWarnings(p.key, system));
  }
  return sentenceWarnings;
}

function tsStr(s: string): string {
  return JSON.stringify(s);
}

function paramDeclsSource(params: PromptParamDecl[] | undefined): string {
  return JSON.stringify(params ?? []);
}

/** Build the projection text from validated entries (exported for the unit
 * pin). Byte-stable: entry order is the SSOT array order, strings are
 * JSON-escaped, LF line endings, trailing newline. */
export function buildPromptRegistrySource(prompts: PromptEntry[]): string {
  const promptEntries = prompts.filter((p) => (p.kind ?? "prompt") === "prompt");
  const templateEntries = prompts.filter((p) => p.kind === "user_template");
  const fragmentEntries = prompts.filter((p) => p.kind === "fragment");
  const keys = promptEntries.map((p) => p.key);
  const templateKeys = templateEntries.map((p) => p.key);
  const fragmentKeys = fragmentEntries.map((p) => p.key);
  const lines: string[] = [
    "// GENERATED from prompts/prompts.json — do not edit by hand; edit the JSON and",
    "// regenerate via: bun scripts/co-newbiz/generate-prompt-registry.ts",
    "// 프롬프트 레지스트리 v3 — 시스템 프롬프트·템플릿·조각·소유 에이전트·장부 purpose의 단일 SSOT 투영.",
    "",
    'export type PromptKind = "prompt" | "user_template" | "fragment";',
    // biome-ignore lint/suspicious/noTemplateCurlyInString: generated template-literal type text
    'export type LocalePolicy = "request" | "search_market" | "none" | `fixed:${string}`;',
    "export interface PromptParamDecl {",
    "  name: string;",
    '  type: "string" | "number" | "boolean";',
    '  source?: "caller" | "locale";',
    "  required?: boolean;",
    "  description?: string;",
    "}",
    "",
    "export interface PromptEntry {",
    "  key: string;",
    '  kind: "prompt";',
    "  /** null이면 호출 시점에 에이전트 키를 지정해야 한다(promptAgent 오버라이드). */",
    "  agent: string | null;",
    "  purpose: string;",
    "  system: string;",
    "  userTemplate?: string;",
    "  localePolicy: LocalePolicy;",
    "  params: PromptParamDecl[];",
    "}",
    "",
    "export interface UserTemplateEntry {",
    "  key: string;",
    '  kind: "user_template";',
    "  parent: string;",
    "  template: string;",
    "  localePolicy?: LocalePolicy;",
    "  params: PromptParamDecl[];",
    "}",
    "",
    "export interface FragmentEntry {",
    "  key: string;",
    '  kind: "fragment";',
    "  text: string;",
    "  params: PromptParamDecl[];",
    "}",
    "",
    `export type PromptKey = ${keys.length > 0 ? keys.map((k) => JSON.stringify(k)).join(" | ") : "never"};`,
    `export type TemplateKey = ${templateKeys.length > 0 ? templateKeys.map((k) => JSON.stringify(k)).join(" | ") : "never"};`,
    `export type FragmentKey = ${fragmentKeys.length > 0 ? fragmentKeys.map((k) => JSON.stringify(k)).join(" | ") : "never"};`,
    "",
    "export const PROMPTS: Record<PromptKey, PromptEntry> = {",
  ];
  for (const p of promptEntries) {
    lines.push(`  ${JSON.stringify(p.key)}: {`);
    lines.push(`    key: ${tsStr(p.key)},`);
    lines.push(`    kind: "prompt",`);
    lines.push(`    agent: ${p.agent === null || p.agent === undefined ? "null" : tsStr(p.agent)},`);
    lines.push(`    purpose: ${tsStr(p.purpose ?? "")},`);
    lines.push(`    system: ${tsStr(p.system ?? "")},`);
    if (p.userTemplate !== undefined) lines.push(`    userTemplate: ${tsStr(p.userTemplate)},`);
    lines.push(`    localePolicy: ${tsStr(p.localePolicy ?? "request")},`);
    lines.push(`    params: ${paramDeclsSource(p.params)},`);
    lines.push("  },");
  }
  lines.push("};");
  lines.push("");
  if (templateEntries.length === 0) {
    lines.push("export const TEMPLATES: Record<TemplateKey, UserTemplateEntry> = {};");
  } else {
    lines.push("export const TEMPLATES: Record<TemplateKey, UserTemplateEntry> = {");
    for (const p of templateEntries) {
      lines.push(`  ${JSON.stringify(p.key)}: {`);
      lines.push(`    key: ${tsStr(p.key)},`);
      lines.push(`    kind: "user_template",`);
      lines.push(`    parent: ${tsStr(p.parent ?? "")},`);
      lines.push(`    template: ${tsStr(p.template ?? "")},`);
      if (p.localePolicy !== undefined) lines.push(`    localePolicy: ${tsStr(p.localePolicy)},`);
      lines.push(`    params: ${paramDeclsSource(p.params)},`);
      lines.push("  },");
    }
    lines.push("};");
  }
  lines.push("");
  if (fragmentEntries.length === 0) {
    lines.push("export const FRAGMENTS: Record<FragmentKey, FragmentEntry> = {};");
  } else {
    lines.push("export const FRAGMENTS: Record<FragmentKey, FragmentEntry> = {");
    for (const p of fragmentEntries) {
      lines.push(`  ${JSON.stringify(p.key)}: {`);
      lines.push(`    key: ${tsStr(p.key)},`);
      lines.push(`    kind: "fragment",`);
      lines.push(`    text: ${tsStr(p.text ?? "")},`);
      lines.push(`    params: ${paramDeclsSource(p.params)},`);
      lines.push("  },");
    }
    lines.push("};");
  }
  lines.push("");
  return lines.join("\n");
}

function normalizeForCheck(text: string): string {
  // Windows checkouts may materialize the generated file with CRLF while the
  // in-memory generator emits LF. Treat line endings as a transport detail so
  // the freshness gate only reports real SSOT/projection drift (same contract
  // as generate-committee-registry.ts).
  return text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
}

if (import.meta.main) {
  const doc = loadDoc();
  const prompts = doc.prompts;
  let sentenceWarnings: string[] = [];
  try {
    sentenceWarnings = validatePromptEntries(prompts);
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  }
  const generated = buildPromptRegistrySource(prompts);

  if (process.argv.includes("--check")) {
    let current: string | null = null;
    try {
      current = readFileSync(OUT, "utf-8");
    } catch {
      current = null;
    }
    if (current === null || normalizeForCheck(current) !== normalizeForCheck(generated)) {
      console.error(`${OUT} stale — regenerate with: bun scripts/co-newbiz/generate-prompt-registry.ts`);
      process.exit(1);
    }
    console.log("prompts.generated.ts is up to date.");
  } else {
    writeFileSync(OUT, generated);
    const counts = {
      prompts: prompts.filter((p) => p.kind === "prompt").length,
      templates: prompts.filter((p) => p.kind === "user_template").length,
      fragments: prompts.filter((p) => p.kind === "fragment").length,
    };
    console.log(
      `prompt registry: ${prompts.length} entries (${counts.prompts} prompts, ${counts.templates} templates, ${counts.fragments} fragments) -> ${OUT}`,
    );
  }

  // Advisory channel — never blocks (exit 0). Aids the AI-1st controlled-language
  // review (design Addendum §A-1, §A-5).
  if (sentenceWarnings.length > 0) {
    console.error(
      `prompt-registry: advisory — ${sentenceWarnings.length} sentence(s) exceed 25 words (controlled-language review aid):`,
    );
    for (const w of sentenceWarnings) console.error(w);
  }
}
