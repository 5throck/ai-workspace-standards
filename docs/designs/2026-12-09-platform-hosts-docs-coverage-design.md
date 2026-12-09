# Platform Hosts and Surfaces — Documentation Coverage

- **Spec ID:** `2026-12-09-platform-hosts-docs-coverage-design`
- **Status:** Implemented
- **Date:** 2026-12-09
- **Scope:** Documentation only. Root `README.md` / `README_ko.md`, `AGENTS.md`, `CONSTITUTION.md` §11.0, `docs/guides/hub-operator-guide.md`, every `templates/<variant>/README.md` + `README_ko.md`, every `templates/<variant>/docs/user-guide.md` + `user-guide_ko.md`, and the `templates/common` README seeds plus `templates/common/docs/context.md`.
- **Related:** `docs/adr/0114-orca-harness-multi-route-model-pinning.md`, `docs/adr/0088-hermes-agent-platform-support.md`, `docs/adr/0093-hermes-md-instruction-file.md`, `docs/adr/0097-supported-surfaces-registry-and-multi-surface-registration.md`, `docs/guides/orca-platform-integration.md`.

## Summary

The workspace's platform vocabulary has three tiers, but the user-facing documentation only stated the
first. Surfaces (the eight rows of the `CONSTITUTION.md` §11.0 registry) deliver instruction files;
hosts (Orca, OpenCode, dsh, zcode) launch those tools and deliver nothing of their own; providers
(deepseek, zai) are model identities reached through Orca routes. Root docs covered surfaces and Orca
but omitted OpenCode, dsh, zcode, deepseek and zai. Variant READMEs and user-guides named no host at
all, and Hermes — a delivered surface since ADR-0088/ADR-0093 — was absent from the variant-facing
docs and the operator guide.

This change makes one consistent statement of the three tiers reach every documentation surface that
discusses platforms, without inventing capabilities: every claim is read from
`docs/workspace-schema.json` (`platform_surfaces.platforms` for capabilities, `models.<platform>` for
tier ids, `orca_routes` for host launch paths).

## Decisions

1. **One paragraph, three tiers, repeated verbatim.** The same supported-platforms line and the same
   hosts-and-providers paragraph appear in every variant README and every variant user-guide. Divergent
   per-variant wording was rejected: the platform profile set is identical for all sixteen variants,
   so divergence could only drift.
2. **Hosts never join the platform table.** Orca, OpenCode, dsh and zcode are described below the
   table and carry no row. A row would claim instruction-file delivery that does not exist
   (ADR-0114; `platform_surfaces.platforms.deepseek.*` and `.zai.*` are all `supported: false`).
3. **The tool count is corrected from 8 to 9.** The README table names nine tools across four
   profiles (Claude Code CLI and Desktop App; Gemini CLI, Antigravity IDE and Antigravity CLI;
   Codex CLI, Desktop App and IDE extension; Hermes Agent). Gemini CLI is labelled the legacy Google
   path of the `gemini` / `gemini-cli` registry families.
4. **Delivery vehicles are chosen by claim class.** `docs/user-guide.md`, `docs/user-guide_ko.md` and
   `docs/context.md` are delivered to the fleet on upgrade (template tree sync). `README.md` is
   `PRESERVE`, so existing project READMEs never receive this note automatically — only new scaffolds
   inherit it from the `templates/common` seed.
5. **`CONSTITUTION.md` stays L0-only.** It is the workspace governance SSOT and is not delivered to
   scaffolded projects, so its three-tier paragraph informs this repository's operators only.

## Consequences

- The fleet receives the classification through a normal W2 upgrade for `docs/user-guide.md` and
  `docs/user-guide_ko.md`. `docs/context.md` is project-evolved in every audited fleet member, so each
  project needs the standard `CONFLICT` adjudication (adopt-template grant or manual merge) before the
  v2.30 text lands there.
- Existing project READMEs keep their current content until a separate backport or explicit sync pass;
  this is the designed `PRESERVE` behavior, not a delivery gap.
- Bilingual parity is preserved: README `content_hash` / `translated_from_hash` and user-guide
  `translated_from_hash` are refreshed in the same change.
