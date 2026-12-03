import { describe, expect, test } from "bun:test";
import { equivalentComposedI18nAgent as equivalent } from "../../scripts/helpers/agent-frontmatter-equivalence.ts";

const template = `---
name: i18n-specialist
version: "1.1.1"
last_updated: "2026-10-28"
lifecycle:
  phase: production
  last_updated: "2026-10-27"
description: "Owns locale configuration"
examples:
  - user: "Review a date"
    assistant: "I will review it"
required_skills:
  - i18n-formatting
  - i18n-layout
---

## Role
Own internationalization guidance.
`;
const reordered = `---
description: Owns locale configuration
name: i18n-specialist
last_updated: 2026-11-07
version: 1.1.1
required_skills: [i18n-formatting, i18n-layout]
examples:
  - user: Review a date
    assistant: I will review it
lifecycle:
  last_updated: 2026-11-07
  phase: production
---

## Role
Own internationalization guidance.
`;

describe("equivalent composed i18n agent", () => {
  test("allows ordering, equivalent scalar formatting and the two preserved dates", () => {
    expect(equivalent(template, reordered)).toBe(true);
    expect(equivalent(template.replaceAll("\n", "\r\n"), reordered)).toBe(true);
  });

  test("rejects substantive body, metadata, version, array ordering and lifecycle changes", () => {
    for (const changed of [
      reordered.replace("Own internationalization guidance.", "Changed instructions."),
      reordered.replace("## Role", "    ## Role"),
      reordered.replace("Own internationalization guidance.", "Own internationalization guidance.  "),
      reordered.replace("Owns locale configuration", "Different purpose"),
      reordered.replace("1.1.1", "1.1.2"),
      reordered.replace("[i18n-formatting, i18n-layout]", "[i18n-layout, i18n-formatting]"),
      reordered.replace("phase: production", "phase: deprecated"),
      reordered.replace("name: i18n-specialist", "name: other"),
      reordered.replace("last_updated: 2026-11-07", "last_updated: not-a-date"),
      reordered.replace("last_updated: 2026-11-07", "last_updated: 2026-02-30"),
      reordered.replace("last_updated: 2026-11-07\n", ""),
    ]) expect(equivalent(template, changed)).toBe(false);
  });

  test("fails closed on duplicate keys, comments, aliases and malformed YAML", () => {
    for (const changed of [
      reordered.replace("name: i18n-specialist", "name: other\nname: i18n-specialist"),
      reordered.replace("  phase: production", "  phase: other\n  phase: production"),
      reordered.replace("  - user: Review a date", "  - user: incorrect\n    user: Review a date"),
      reordered.replace("description: Owns", "# retained comment\ndescription: Owns"),
      reordered.replace("description: Owns locale configuration", "description: *alias"),
      reordered.replace("required_skills: [i18n-formatting, i18n-layout]", "required_skills: [*alias, i18n-layout]"),
      reordered.replace("required_skills: [i18n-formatting, i18n-layout]", "required_skills: [{a: 1, a: 2}]"),
      reordered.replace("required_skills: [i18n-formatting, i18n-layout]", "required_skills: ["),
    ]) expect(equivalent(template, changed)).toBe(false);
  });
});
