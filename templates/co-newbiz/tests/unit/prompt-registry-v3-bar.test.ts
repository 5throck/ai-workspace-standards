// Prompt registry v3 machine bar tests (ADR-0230 / design §5.4, §11.1).
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  buildPromptRegistrySource,
  validatePromptEntries,
  type PromptEntry,
} from "../../scripts/co-newbiz/generate-prompt-registry.ts";

const PROJECT_ROOT = join(import.meta.dirname, "../..");
const ssot = JSON.parse(readFileSync(join(PROJECT_ROOT, "app/web-next/prompts/prompts.json"), "utf8")) as {
  prompts: PromptEntry[];
};

function systemWithLanguage(language = "{{> _shared.language_directive}}"): string {
  return [
    "# Evidence boundary",
    "Never fabricate facts.",
    "",
    "# Task",
    "Do the task.",
    "",
    "# Output contract",
    "Return ONE JSON object and nothing else. No prose. No code fences.",
    "Explanation style: conclusion first.",
    "",
    "# Language",
    language,
    "",
    "# Proposal-only disclaimer",
    "This output is a proposal.",
  ].join("\n");
}

function fixturePrompt(over: Partial<PromptEntry> = {}): PromptEntry {
  return {
    key: "fixture.prompt",
    kind: "prompt",
    agent: "pm",
    purpose: "fixture purpose",
    system: systemWithLanguage(),
    localePolicy: "request",
    params: [],
    ...over,
  };
}

function fixtureFragment(over: Partial<PromptEntry> = {}): PromptEntry {
  return {
    key: "_shared.fixture_fragment",
    kind: "fragment",
    text: "fragment text",
    params: [],
    ...over,
  };
}

const DEFAULT_DIRECTIVE_ENTRY: PromptEntry = {
  key: "_shared.language_directive",
  kind: "fragment",
  text: "Write every narrative value in {{languageName}}.",
  params: [{ name: "languageName", type: "string", source: "locale", required: true }],
};

function validate(prompts: PromptEntry[], now = new Date("2026-12-16T00:00:00Z")) {
  const hasDirective = prompts.some((p) => p.kind === "fragment" && p.key === "_shared.language_directive");
  const all = hasDirective ? prompts : [DEFAULT_DIRECTIVE_ENTRY, ...prompts];
  return validatePromptEntries(all, { now });
}

describe("prompt registry v3 machine bar", () => {
  test("the live SSOT passes and carries no transitional allowlist field", () => {
    expect(Object.hasOwn(ssot, "transitionalAllowlist")).toBe(false);
    expect(() => validate(ssot.prompts)).not.toThrow();
    const src = readFileSync(join(PROJECT_ROOT, "app/web-next/prompts/prompts.json"), "utf8");
    expect(src).not.toContain("transitionalAllowlist");
  });

  test("Hangul is banned anywhere in system / userTemplate / template / fragment text", () => {
    const withHangul = fixturePrompt({
      system: systemWithLanguage().replace("Do the task.", 'Do the task. Respond in Korean marker "검증 필요".'),
    });
    expect(() => validate([withHangul])).toThrow(/contains Hangul/);
    const withHangulUser = fixturePrompt({
      userTemplate: "Use {{industry}} 검증",
      params: [{ name: "industry", type: "string" }],
    });
    expect(() => validate([withHangulUser])).toThrow(/contains Hangul/);
    expect(() => validate([fixtureFragment({ text: "한국어 fragment" })])).toThrow(/contains Hangul/);
  });

  test("no transitional allowlist path remains: Hangul always fails even when a legacy option is passed", () => {
    const withHangul = fixturePrompt({
      system: systemWithLanguage().replace("Do the task.", "Do the task. 검증 필요."),
    });
    expect(() => validate([withHangul])).toThrow(/contains Hangul/);
    expect(() =>
      validatePromptEntries([DEFAULT_DIRECTIVE_ENTRY, withHangul], {
        transitionalAllowlist: [
          { key: "fixture.prompt", reason: "legacy marker until PR 7 migration", expires: "2027-03-31" },
        ],
      } as never),
    ).toThrow(/contains Hangul/);
    const generatorSrc = readFileSync(join(PROJECT_ROOT, "scripts/co-newbiz/generate-prompt-registry.ts"), "utf8");
    expect(generatorSrc).not.toContain("loadTransitionalAllowlist");
    expect(generatorSrc).not.toContain("validateAllowlist");
    expect(generatorSrc).not.toContain("parseExpiry");
  });

  test("template validation rejects undeclared/unused params, unknown fragment, cycle and non-boolean conditional", () => {
    expect(() =>
      validate([fixturePrompt({ system: systemWithLanguage().replace("Do the task.", "Do {{thing}}.") })]),
    ).toThrow(/undeclared param 'thing'/);
    expect(() =>
      validate([
        fixturePrompt({
          system: systemWithLanguage().replace("Do the task.", "Do the task."),
          params: [{ name: "unused", type: "string" }],
        }),
      ]),
    ).toThrow(/unused param 'unused'/);
    expect(() =>
      validate([fixturePrompt({ system: systemWithLanguage().replace("Do the task.", "{{> _shared.nope}}") })]),
    ).toThrow(/unknown fragment '_shared.nope'/);
    expect(() =>
      validate([
        fixtureFragment({ key: "_shared.cycle_a", text: "a {{> _shared.cycle_b}}" }),
        fixtureFragment({ key: "_shared.cycle_b", text: "b {{> _shared.cycle_a}}" }),
        fixturePrompt(),
      ]),
    ).toThrow(/cycle/);
    expect(() =>
      validate([
        fixturePrompt({
          system: systemWithLanguage().replace("Do the task.", "{{#flag}}x{{/flag}}"),
          params: [{ name: "flag", type: "string" }],
        }),
      ]),
    ).toThrow(/requires a boolean param/);
    expect(() =>
      validate([
        fixturePrompt({
          system: systemWithLanguage().replace("Do the task.", "{{#flag}}x{{/flag}}"),
          params: [{ name: "flag", type: "boolean" }],
        }),
      ]),
    ).not.toThrow();
  });

  test("kind / parent / localePolicy validation", () => {
    expect(() => validate([fixturePrompt({ kind: "bogus" as never })])).toThrow(/invalid or missing kind/);
    expect(() => validate([fixturePrompt({ localePolicy: "sometimes" } as Partial<PromptEntry>)])).toThrow(
      /invalid or missing localePolicy/,
    );
    expect(() => validate([fixturePrompt({ localePolicy: "fixed:english" } as Partial<PromptEntry>)])).toThrow(
      /invalid or missing localePolicy/,
    );
    expect(() => validate([fixturePrompt({ localePolicy: "fixed:en" })])).not.toThrow();
    expect(() => validate([fixturePrompt({ localePolicy: "fixed:$outputLocale" })])).not.toThrow();
    expect(() => validate([fixturePrompt({ localePolicy: "search_market" })])).not.toThrow();
    expect(() =>
      validate([
        fixturePrompt({ localePolicy: "none", system: systemWithLanguage("No narrative output is produced.") }),
      ]),
    ).not.toThrow();

    const template: PromptEntry = {
      key: "fixture.prompt.variant",
      kind: "user_template",
      parent: "fixture.prompt",
      template: "Use {{industry}}",
      params: [{ name: "industry", type: "string" }],
    };
    expect(() => validate([fixturePrompt(), template])).not.toThrow();
    expect(() =>
      validate([fixturePrompt(), { ...template, parent: "_shared.fixture_fragment" }, fixtureFragment()]),
    ).toThrow(/parent .* is not a prompt entry/);
    expect(() => validate([fixturePrompt(), { ...template, parent: "missing" }])).toThrow(/is not a prompt entry/);
    expect(() => validate([fixturePrompt(), { ...template, localePolicy: "none" }])).toThrow(/differences|differs/);
    expect(() => validate([{ ...template, parent: "fixture.prompt" }])).toThrow(/is not a prompt entry/);
  });

  test("# Language section must be the directive include (or a no-narrative note for policy none)", () => {
    expect(() => validate([fixturePrompt({ system: systemWithLanguage("Write in Korean regardless.") })])).toThrow(
      /must include \{\{> _shared\.language_directive\}\} exactly once/,
    );
    expect(() =>
      validate([
        fixturePrompt({
          system: systemWithLanguage("{{> _shared.language_directive}}\n{{> _shared.language_directive}}"),
        }),
      ]),
    ).toThrow(/exactly once/);
    expect(() =>
      validate([
        fixturePrompt({
          localePolicy: "none",
          system: systemWithLanguage("{{> _shared.language_directive}}"),
        }),
      ]),
    ).toThrow(/localePolicy none but its # Language section includes the language directive/);
    expect(() =>
      validate([fixturePrompt({ localePolicy: "none", system: systemWithLanguage("Plain text.") })]),
    ).toThrow(/no-narrative note/);
  });

  test("projection includes prompt, user_template and fragment records", () => {
    const prompts = [
      fixturePrompt(),
      {
        key: "fixture.prompt.variant",
        kind: "user_template" as const,
        parent: "fixture.prompt",
        template: "Use {{industry}}",
        params: [{ name: "industry", type: "string" as const }],
      },
      fixtureFragment(),
    ];
    validate(prompts);
    const src = buildPromptRegistrySource(prompts);
    expect(src).toContain("PROMPTS: Record<PromptKey, PromptEntry>");
    expect(src).toContain("TEMPLATES: Record<TemplateKey, UserTemplateEntry>");
    expect(src).toContain("FRAGMENTS: Record<FragmentKey, FragmentEntry>");
    expect(src).toContain('"fixture.prompt.variant"');
    expect(src).toContain('"_shared.fixture_fragment"');
  });
});
