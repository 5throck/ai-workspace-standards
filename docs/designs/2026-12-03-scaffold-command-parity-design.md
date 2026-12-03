# Scaffold command parity and quoted skill versions

## Problem

Nightly Scaffold E2E #74 exposed missing Gemini command files for variant-only Claude commands. The canonical command renderer is already available, but several variants had never received its generated TOML files. The same run reported missing versions for the co-learning skill even though the YAML frontmatter contained a quoted semantic version; the hook used a narrower parser than the skill registry.

## Decision

Generate missing variant command counterparts using the existing `renderGeminiToml` renderer, leaving `gemini-parity: skip` sources and existing files untouched. Both lifecycle hooks reuse the existing skill-registry version extractor, whose accepted quoted and unquoted version syntax matches the registry. Keep the root and common hook copies identical. Preserve all warnings for truly missing versions and command counterparts.

The declared co-safety meeting fork already permits `meeting.md`; its rendered `meeting.toml` is allowed only under the co-safety Gemini commands surface. Other variants and other surfaces retain the existing rejection.

## Acceptance

1. Every variant Claude command not marked Gemini-skip has a Gemini counterpart from the common or variant overlay; variant-only generated counterparts equal the renderer output.
2. Post-write checks accept quoted and unquoted version fields and still warn when the version is missing.
3. Pre-commit accepts a staged skill with a quoted version. Root and common hook copies remain byte-identical.
4. The generated command files retain the existing renderer's argument mapping and injection refusal.
