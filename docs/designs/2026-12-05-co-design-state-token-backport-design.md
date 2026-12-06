# co-design state token backport

## Problem and evidence

The co-design variant template already ships the state-token component contracts,
playground styles and smoke assertions from project commit `ee56d35`, but its
`tokens.json` lacks the corresponding token declarations. The playground uses
these declarations for interaction states and border widths.

## Decision

Promote the missing primitive, semantic, component and dark-theme state tokens
from the co-design project into the variant token source. Preserve every
existing template token value, including `component.input.padding`, which is
still consumed by the playground. Add the project's axis-specific input tokens
without removing the existing token. Do not import the project's unrelated
changes to component spacing and radii.

The dark theme's primary active color follows the project state-token contract.
This change supplies existing UI contracts; it does not introduce a new user
interface or change component structure.

## Validation

- Compile the template tokens to CSS and TypeScript and confirm the existing
  playground state properties and input padding are emitted.
- Run the co-design playground smoke test and the component and theme checks
  of `design-lint.ts`. The smoke test must report any missing production-bundle
  verification as a skip, not a pass.
- Verify that existing token values are retained and theme overrides are
  restricted to supported color/shadow groups.

## Accessibility and visual verification

The existing component contracts target WCAG 2.1 AA and retain their current
focus and state semantics. The new declarations restore previously undefined
state properties; interactive rendered checks at narrow and wide viewports are
needed before claiming visual or accessibility verification of the playground.
