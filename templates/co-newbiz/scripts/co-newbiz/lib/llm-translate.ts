// @version 1.0.0
// Shared LLM translation helper for repository documentation and data files.
// Uses the registered i18n.localize_fields prompt (translation-only boundary,
// deterministic validator, one retry with the JSON retry reminder) so scripts
// that translate wiki pages, library documents or glossary aliases share the
// same prompt and validation contract as the runtime localization job.
import { completeDetailed, type LlmMessage } from "../../../app/web-next/lib/llm.ts";
import { renderFragment, renderPrompt } from "../../../app/web-next/lib/prompts.ts";
import { validateTranslation } from "../../../app/web-next/lib/localization/validator.ts";

export interface TranslateCallResult {
  text: string;
}

export type TranslateCall = (
  messages: LlmMessage[],
  opts: { maxTokens: number; agent: unknown },
) => Promise<TranslateCallResult>;

function parseJsonObject(raw: string): unknown {
  const cleaned = String(raw ?? "")
    .replace(/```(?:json)?/gi, "")
    .trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) return undefined;
  try {
    return JSON.parse(cleaned.slice(start, end + 1)) as unknown;
  } catch {
    return undefined;
  }
}

/** Translate a map of string values into targetLocale, validating the reply. */
export async function translateStringMap(
  source: Record<string, string>,
  targetLocale: string,
  opts: { callLlm?: TranslateCall; maxTokens?: number } = {},
): Promise<Record<string, string>> {
  const call: TranslateCall =
    opts.callLlm ??
    ((messages, callOpts) =>
      completeDetailed(messages, {
        temperature: 0,
        maxTokens: callOpts.maxTokens,
        agent: callOpts.agent as Parameters<typeof completeDetailed>[1]["agent"],
      }));
  const rendered = renderPrompt("i18n.localize_fields", {
    outputLocale: targetLocale,
    params: { fields: JSON.stringify(source) },
  });
  const maxTokens = opts.maxTokens ?? Math.min(8000, Math.max(1000, JSON.stringify(source).length + 800));
  const agent = { ...rendered.agent, functionName: "i18n.localize_fields" };
  let messages = rendered.messages;
  let lastViolations = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const result = await call(messages, { maxTokens, agent });
    const parsed = parseJsonObject(result.text);
    const validated = validateTranslation({ source, target: parsed, targetLocale });
    if (validated.ok && validated.target) return validated.target;
    lastViolations = validated.violations.map((v) => `${v.path ?? "root"}:${v.code}`).join(", ");
    const reminder = renderFragment("_shared.json_retry_reminder");
    const suffix = `\n\nValidation failed (${lastViolations}). Fix those fields and return the complete JSON map with the same keys.`;
    const last = messages[messages.length - 1];
    messages =
      last?.role === "user"
        ? [...messages.slice(0, -1), { ...last, content: `${last.content}\n\n${reminder}${suffix}` }]
        : [...messages, { role: "user", content: `${reminder}${suffix}` }];
  }
  throw new Error(`translation validation failed after retry (${lastViolations})`);
}
