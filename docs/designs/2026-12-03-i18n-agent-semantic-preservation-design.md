# I18n Agent Semantic Preservation

## Status

Implemented candidate; scoped to T-20261203-003. This does not authorize a fleet upgrade, grant a disposition, or establish completion of that ticket.

## Problem

The composed `i18n-specialist` agent can have the same version, meaningful metadata and body as a project copy but a different YAML field order or project-maintained `last_updated` values. Byte comparison treats those copies as content drift. A 2026-12-03 read-only comparison against freshly checked remote-tracking heads found 14 composed variants with matching bodies and matching parsed fields other than the two date fields; 13 differed in both dates and one in the nested lifecycle date. Project files are not rewritten to establish equivalence.

## Decision

For the composed `agents/i18n-specialist.md` path only, with no local edits to that path and equal versions, permit a no-write, no-baseline-update `SKIP` when both parsed mappings match after masking only valid top-level and nested lifecycle `last_updated` dates. Other lifecycle fields, keys, scalar types, arrays and body text must match. Body comparison normalizes CRLF to LF and ignores final newline count only; leading indentation and trailing spaces remain significant. The result is an informational preservation decision, not a successful delivery.

Parsing is fail closed. Invalid frontmatter, duplicate mapping keys, comments, YAML flow mappings, tags, aliases, unsafe keys, unknown scalar shapes, missing/invalid project dates or unequal versions keep the original conflict/provenance path. An uncommitted project edit never qualifies. Any substantive metadata or body change retains existing protection; no `--disposition`, project copy, template copy or baseline is written for an equivalent result. New source comments may cause conservative false negatives.

## Verification

Unit tests cover key ordering and date representations, changed body/version/arrays/lifecycle, dirty files, duplicate keys, comments, YAML aliases, malformed input and preserved bytes/baseline. Existing composed-stub integration checks continue to require real project evolution to be preserved as an error. Fleet examples are read-only evidence, not a replacement for a gated dry-run of each actual upgrade tree.

## Limitations

The comparator is deliberately restricted to one agent and a conservative YAML subset. It does not adjudicate other delivery conflicts or overwrite project-owned content. It does not close T-20261203-003 until the change lands and fresh, properly gated per-project dry-runs demonstrate the intended outcome; T-20261203-002 remains open until every fleet dry-run is clean.
