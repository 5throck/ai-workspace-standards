// 프롬프트 레지스트리 접근 헬퍼 — 호출 지점은 키로만 프롬프트·에이전트 메타를 참조한다.
// SSOT: prompts/prompts.json (→ prompts.generated.ts, 재생성 스크립트로만 갱신).
// v3 (ADR-0230 / design 2026-12-16-llm-output-locale §5): renderPrompt() renders
// the registry system/template with the language directive filled for the
// entry's localePolicy. The migration wrappers systemMessage()/promptSystem()
// were removed in PR 16 (design §12 row 16).
import { createHash } from "node:crypto";
import {
  FRAGMENTS,
  PROMPTS,
  TEMPLATES,
  type FragmentEntry,
  type FragmentKey,
  type LocalePolicy,
  type PromptEntry,
  type PromptKey,
  type PromptParamDecl,
  type TemplateKey,
  type UserTemplateEntry,
} from "./prompts.generated.ts";
import type { AgentCallMeta, LlmMessage } from "./llm.ts";
import { defaultLocale, defaultLocaleConfig, type Locale, type LocaleConfig } from "../i18n/config.ts";
import {
  buildParamValues,
  collectFragmentSources,
  collectTemplateUsage,
  expandTemplate,
  parseTemplate,
  renderTemplateNodes,
  validateTemplateEntry,
  type PromptParamDecl as TemplateParamDecl,
  type TemplateFragmentLike,
  type TemplateParamValue,
} from "./prompt-template.ts";

export type { FragmentKey, LocalePolicy, PromptKey, PromptParamDecl, TemplateKey };
export type { PromptEntry, UserTemplateEntry, FragmentEntry };

/** Language name used by localePolicy `search_market`: output follows the search
 * market language requested in the user message, not the user's output locale. */
export const SEARCH_MARKET_LANGUAGE_NAME =
  "the search market language requested in the user message (defaulting to Korean)";

const FRAGMENT_RECORD = FRAGMENTS as unknown as Record<string, TemplateFragmentLike>;
const PROMPT_RECORD = PROMPTS as unknown as Record<string, PromptEntry | undefined>;
const TEMPLATE_RECORD = TEMPLATES as unknown as Record<string, UserTemplateEntry | undefined>;

export interface RenderPromptOptions {
  params?: Record<string, string | number | boolean>;
  outputLocale: Locale;
  /** Runtime agent override for prompts whose registry agent is null
   * (the committee prompts choose the seat at call time). */
  agentKey?: string;
  /** Optional test seam: inject a locale registry (design §11.4 third-locale test). */
  config?: LocaleConfig;
}

/** Sentinel agent key returned by renderPrompt for a dynamic-agent prompt
 * rendered without an explicit agentKey (dry render only; call sites that
 * write the run ledger always pass agentKey). */
export const DYNAMIC_AGENT_KEY = "dynamic";

export interface RenderPromptResult {
  messages: LlmMessage[];
  agent: AgentCallMeta;
  /** Stable hash of the registry source (system + template + included fragments), not rendered text. */
  templateHash: string;
}

export interface RenderFragmentOptions {
  params?: Record<string, string | number | boolean>;
  /** Required only when the fragment declares a locale-sourced param. */
  outputLocale?: Locale;
  /** Optional test seam: inject a locale registry (design §11.4 third-locale test). */
  config?: LocaleConfig;
}

interface ResolvedPromptSource {
  key: string;
  entryKind: "prompt" | "user_template";
  prompt: PromptEntry;
  templateKey: string | null;
  template: string | null;
  params: PromptParamDecl[];
  localePolicy: LocalePolicy;
}

function resolvePromptSource(key: PromptKey | TemplateKey): ResolvedPromptSource {
  const direct = PROMPT_RECORD[key as string];
  if (direct) {
    return {
      key: direct.key,
      entryKind: "prompt",
      prompt: direct,
      templateKey: null,
      template: direct.userTemplate ?? null,
      params: direct.params ?? [],
      localePolicy: direct.localePolicy ?? "request",
    };
  }
  const template = TEMPLATE_RECORD[key as string];
  if (template) {
    const parent = PROMPT_RECORD[template.parent];
    if (!parent) throw new Error(`prompt template '${template.key}' has unknown parent '${template.parent}'`);
    return {
      key: template.key,
      entryKind: "user_template",
      prompt: parent,
      templateKey: template.key,
      template: template.template,
      params: [...(parent.params ?? []), ...(template.params ?? [])],
      localePolicy: template.localePolicy ?? parent.localePolicy ?? "request",
    };
  }
  throw new Error(`prompt '${String(key)}' is not in the registry`);
}

function assertOutputLocale(
  outputLocale: unknown,
  config: LocaleConfig = defaultLocaleConfig,
): asserts outputLocale is Locale {
  if (!config.isLocale(outputLocale)) {
    throw new Error(
      `invalid outputLocale '${String(outputLocale)}' — expected an active or preview locale code from the locale registry`,
    );
  }
}

function resolveLanguageName(
  policy: LocalePolicy,
  outputLocale: Locale,
  config: LocaleConfig = defaultLocaleConfig,
): string | undefined {
  if (policy === "none") return undefined;
  if (policy === "search_market") return SEARCH_MARKET_LANGUAGE_NAME;
  if (policy.startsWith("fixed:")) {
    const code = policy.slice("fixed:".length);
    // `fixed:$outputLocale` is a runtime target locale (translation prompts):
    // the output language is fixed to the caller's outputLocale parameter
    // rather than the viewer's request locale. The hash stays registry-source
    // stable across target locales because the policy string is unchanged.
    if (code === "$outputLocale") {
      const dynamic = config.getLocaleEntry(outputLocale);
      if (!dynamic) throw new Error(`unknown output locale '${outputLocale}'`);
      return dynamic.llmLanguageName;
    }
    const entry = config.getLocaleEntry(code);
    if (!entry) throw new Error(`localePolicy fixed:${code} references an unknown locale '${code}'`);
    return entry.llmLanguageName;
  }
  const entry = config.getLocaleEntry(outputLocale);
  if (!entry) throw new Error(`unknown output locale '${outputLocale}'`);
  return entry.llmLanguageName;
}

function renderTemplates(args: {
  label: string;
  templates: string[];
  params: PromptParamDecl[];
  callerParams?: Record<string, unknown>;
  builtins?: Record<string, string>;
}): string[] {
  const validation = validateTemplateEntry({
    label: args.label,
    templates: args.templates,
    params: args.params as TemplateParamDecl[],
    fragments: FRAGMENT_RECORD,
  });
  const values: Map<string, TemplateParamValue> = buildParamValues({
    label: args.label,
    declarations: validation.declarations,
    callerParams: args.callerParams,
    builtins: args.builtins,
  });
  return args.templates.map((template) => {
    const parsed = parseTemplate(template);
    const expanded = expandTemplate(parsed, FRAGMENT_RECORD, args.label);
    return renderTemplateNodes(expanded.nodes, values, args.label);
  });
}

/** Locale-stable hash of the registry source (system + template + included fragments). */
export function computeTemplateHash(source: {
  system: string;
  template?: string | null;
  localePolicy?: LocalePolicy;
}): string {
  const parts: string[] = [source.localePolicy ?? "request", source.system, source.template ?? ""];
  parts.push(...collectFragmentSources(source.system, FRAGMENT_RECORD));
  if (source.template) parts.push(...collectFragmentSources(source.template, FRAGMENT_RECORD));
  return createHash("sha256").update(parts.join("\u0000")).digest("hex").slice(0, 16);
}

function renderSystemText(
  source: ResolvedPromptSource,
  outputLocale: Locale,
  params?: Record<string, unknown>,
  builtinsOverride?: Record<string, string>,
  config: LocaleConfig = defaultLocaleConfig,
): string {
  const languageName = resolveLanguageName(source.localePolicy, outputLocale, config);
  const builtins: Record<string, string> = builtinsOverride ?? (languageName !== undefined ? { languageName } : {});
  // System-only rendering validates only caller params the system template actually uses
  // (userTemplate params belong to the prompt as a whole and must not read as "unused").
  const systemUsage = collectTemplateUsage(
    expandTemplate(parseTemplate(source.prompt.system), FRAGMENT_RECORD, source.key).nodes,
  );
  const rendered = renderTemplates({
    label: source.key,
    templates: [source.prompt.system],
    params: source.params.filter(
      (p) => (p.source ?? "caller") === "caller" && systemUsage.params.has(p.name),
    ) as TemplateParamDecl[],
    callerParams: params,
    builtins,
  });
  return rendered[0];
}

/** Render a registry prompt (or user_template) into messages + run-ledger metadata. */
export function renderPrompt(key: PromptKey | TemplateKey, opts: RenderPromptOptions): RenderPromptResult {
  if (!opts || typeof opts !== "object") {
    throw new Error("renderPrompt: options with outputLocale are required");
  }
  const config = opts.config ?? defaultLocaleConfig;
  assertOutputLocale(opts.outputLocale, config);
  const source = resolvePromptSource(key);
  const languageName = resolveLanguageName(source.localePolicy, opts.outputLocale, config);
  const builtins: Record<string, string> = languageName !== undefined ? { languageName } : {};
  const templates: string[] = [source.prompt.system];
  if (source.template !== null) templates.push(source.template);
  const rendered = renderTemplates({
    label: source.key,
    templates,
    params: source.params as TemplateParamDecl[],
    callerParams: opts.params,
    builtins,
  });
  const messages: LlmMessage[] = [{ role: "system", content: rendered[0] }];
  if (source.template !== null) {
    messages.push({ role: "user", content: rendered[1] });
  }
  const detail: Record<string, unknown> = { outputLocale: opts.outputLocale };
  if (source.entryKind === "user_template") detail.template = source.key;
  const staticAgent = opts.agentKey ?? source.prompt.agent ?? undefined;
  const agent: AgentCallMeta = staticAgent
    ? promptAgent(key, { key: staticAgent, detail })
    : { key: DYNAMIC_AGENT_KEY, purpose: source.prompt.purpose, detail };
  return {
    messages,
    agent,
    templateHash: computeTemplateHash({
      system: source.prompt.system,
      template: source.template,
      localePolicy: source.localePolicy,
    }),
  };
}

/** Render a registry fragment directly (e.g. the dry-run sample input or the JSON retry reminder). */
export function renderFragment(key: FragmentKey, opts: RenderFragmentOptions = {}): string {
  const fragment = (FRAGMENTS as unknown as Record<string, FragmentEntry | undefined>)[key as string];
  if (!fragment) throw new Error(`fragment '${String(key)}' is not in the registry`);
  const config = opts.config ?? defaultLocaleConfig;
  const outputLocale = opts.outputLocale ?? config.defaultLocale;
  assertOutputLocale(outputLocale, config);
  const hasLocaleParam = (fragment.params ?? []).some((p) => (p.source ?? "caller") === "locale");
  const builtins: Record<string, string> = hasLocaleParam
    ? { languageName: config.getLocaleEntry(outputLocale)?.llmLanguageName ?? outputLocale }
    : {};
  const rendered = renderTemplates({
    label: key,
    templates: [fragment.text],
    params: fragment.params as TemplateParamDecl[],
    callerParams: opts.params,
    builtins,
  });
  return rendered[0];
}

/** Render the system text of a prompt or user_template for an output locale. */
export function renderSystemPrompt(
  key: PromptKey | TemplateKey,
  outputLocale: Locale = defaultLocale,
  config: LocaleConfig = defaultLocaleConfig,
): string {
  assertOutputLocale(outputLocale, config);
  const source = resolvePromptSource(key);
  return renderSystemText(source, outputLocale, undefined, undefined, config);
}

/** 카탈로그 purpose for a prompt or user_template (user_template inherits parent). */
export function promptPurpose(key: PromptKey | TemplateKey): string {
  return resolvePromptSource(key).prompt.purpose;
}

/** Caller param declarations for a prompt or user_template (system/template merged). */
export function promptParams(key: PromptKey | TemplateKey): PromptParamDecl[] {
  return resolvePromptSource(key).params;
}

/** Raw user template source of a prompt or user_template (null when the entry has none). */
export function promptTemplateSource(key: PromptKey | TemplateKey): string | null {
  return resolvePromptSource(key).template;
}

/** Registry key of the selected user_template variant, or null for a plain prompt. */
export function promptTemplateKey(key: PromptKey | TemplateKey): string | null {
  const source = resolvePromptSource(key);
  return source.entryKind === "user_template" ? source.key : null;
}

/**
 * 키에 해당하는 런 장부(AgentCallMeta) 메타. agent=null인 항목은 호출 시점
 * 에이전트 키 오버라이드가 필수다.
 *
 * purpose는 카탈로그(프롬프트 SSOT) purpose를 기본값으로 유지한다 — /api/flows/runs의
 * catalogMatched·단계/활동 귀속(purpose → PM_CATALOG)이 정확 일치에 의존하므로 호출
 * 지점은 purpose를 동적 자유 문자열로 덮어쓰지 않는다. 세부 구분(단계·라운드·역할·
 * purposeDetail 등)은 `detail` 메타로 넘긴다. 기존 호출자 호환을 위해 purpose 오버라이드
 * 자체는 막지 않지만, 카탈로그 귀속이 필요한 호출은 오버라이드 없이 detail을 쓴다.
 * contextType/contextId/detail과 ADR-0155 프로젝트 메타는 그대로 전달한다.
 */
export function promptAgent(key: PromptKey | TemplateKey, overrides: Partial<AgentCallMeta> = {}): AgentCallMeta {
  const source = resolvePromptSource(key);
  const entry = source.prompt;
  const agentKey = overrides.key ?? entry.agent;
  if (!agentKey) throw new Error(`prompt '${String(key)}' has no static agent — pass overrides.key`);
  const detail =
    source.entryKind === "user_template"
      ? { template: source.templateKey ?? String(key), ...(overrides.detail ?? {}) }
      : overrides.detail;
  return {
    key: agentKey,
    purpose: overrides.purpose ?? entry.purpose,
    contextType: overrides.contextType,
    contextId: overrides.contextId,
    ...(overrides.projectId !== undefined ? { projectId: overrides.projectId } : {}),
    ...(overrides.functionName !== undefined ? { functionName: overrides.functionName } : {}),
    ...(overrides.promptHash !== undefined ? { promptHash: overrides.promptHash } : {}),
    ...(detail !== undefined ? { detail } : {}),
  };
}
