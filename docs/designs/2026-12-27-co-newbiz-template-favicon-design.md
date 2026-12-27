# Include the reviewed favicon in the co-newbiz template

- **Spec ID:** `2026-12-27-co-newbiz-template-favicon-design`
- **Date:** 2026-12-27
- **Status:** implemented

The owner approved including the existing co-newbiz favicon. Select it from
the template's current pinned source commit and pin its exact SHA-256 digest
in the export manifest. A changed binary must pass the regular review gate
before a later export can include it. Preserve the existing text review
and sign-off requirements.

Validate that the source and template icon bytes match and the export passes
the automated gates. Confirm that the published template diff contains only
the favicon and its delivery records.
