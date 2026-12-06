# Generalized co-security decision gates

## Problem and scope

The co-security project has network exposure and authorization decision gates in
`Projects/co-security/decisions/gates.yaml`. The variant template does not.
The network gate names a project-specific service port and decision record. The
authorization gate names a project-owned validator that the template does not
deliver. Copying these rows into every project would assert facts that do not
hold there. Generalize the reusable decisions while retaining each project's
own records, configuration, and stricter policy.

## Evidence and constraints

- ADR-0083 distinguishes gate definitions from decision records. The skill graph
  projects `decisions/gates.yaml`; a gate row is not an execution engine.
- `templates/co-security/skills/verify-authorization/SKILL.md` defines a
  fail-closed authorization check, including hub registry checks. Existing PM
  dispatch enforcement is scoped to agents declaring that skill. Some variant
  agent prose imposes a broader preflight. The generalized row must not weaken
  either requirement or claim broader automatic enforcement.
- `Projects/co-security/scripts/verify-authorization-gate.ts` is project-owned.
  It is not present in the effective template. A gate must not require that
  script or promise its 24-hour artifact unless a project actually has it.
- The project's network exception is limited to its own named service and
  decision. It is not a blanket authorization for other published ports.
- `decisions/gates.yaml` uses sync-with-conflict protection. Existing divergent
  project gate files require review; this change must not silently overwrite
  their project-authored rows or approve their decision records.

## Decision

1. Add `DG-AUTH-01` to the co-security template gate definitions at S1, with PM
   as decider. Require the delivered `verify-authorization` skill to return
   PASS before covered engagement work or dispatch, including hub registry
   verification when applicable. Missing, invalid, expired, out-of-scope, or
   unverified evidence blocks the applicable action. Require verification of
   identity and authority by a human where the skill requires it. State that
   a project may have additional stricter requirements. The inputs should use
   existing declared output types such as `authorization_record` and
   `engagement_scope`, not nonexistent script paths.
2. Add `DG-NETWORK-01` at the S2 deployment/hardening decision, with PM as
   decider. It applies only when the deployment actually publishes a host port.
   Each host publish defaults to a loopback binding. A non-loopback binding
   requires a project decision record that names the affected service and host
   port, approved scope, rationale, and controls. An absent or unclear binding,
   missing exception, or exception that does not cover the exact publish means
   rework. For an engagement without host port publishing, record the gate as
   not applicable with evidence; never interpret absent or unreadable
   deployment configuration as proof that no host port is published.
3. Keep the existing `proceed`/`rework` outcomes and `DEC` record kind. A
   documented not-applicable ruling is a proceed decision with its reason in
   the record, not a new unrecognized outcome. Add any necessary declared input
   output type for deployment topology, in the template output-type registry,
   so graph consumers do not receive dangling references.
4. Document operator steps and the distinction between a decision definition,
   an actual human-reviewed decision record, and any project-specific machine
   checks. The operator identifies actual host addresses and ports from the
   rendered deployment configuration, including variable substitutions and
   runtime profiles. The operator reviews IPv4 and IPv6. A wildcard address,
   unspecified host address, or non-loopback address is non-loopback. Unknown
   substitutions are blocked, not assumed safe. Do not add a decision ID,
   fixed port, open-ended exception, or project-specific deployment artifact to
   the template.
5. Do not alter dispatch hooks, CI, a project's decision file, or a deployed
   service. This change neither creates automatic network enforcement nor
   claims to verify signature authenticity. Existing project-owned validation
   remains in force. A later enforcement project would need its own design,
   threat model and permission to modify the relevant enforcement surface.
6. The graph generator must materialize a gate input as an output-type node
   when it is declared in the variant's `_output-types.yaml`, including external
   evidence without a producer. Do not synthesize producer edges. Undeclared
   inputs remain dangling so graph validation still rejects them. Keep the L0
   generator and common delivery copy identical.

## Files and implementation guidance

| File | Change |
|---|---|
| `templates/co-security/decisions/gates.yaml` | Add the two reusable decision definitions using the existing schema. |
| `templates/co-security/procedures/_output-types.yaml` | Add a deployment topology evidence type if needed for graph integrity. |
| `templates/co-security/docs/user-guide.md` | Explain applicability, evidence, rework, and human decision duties. |
| `templates/co-security/docs/skill-graph.json` | Regenerate only through the existing graph generator if it tracks the new nodes. |
| Relevant validation tests | Cover the declared gate structure and example decision cases without pretending that YAML itself enforces them. |

## Acceptance criteria

- Both gate IDs are unique, have a valid stage, PM decider, declared inputs,
  closed outcomes and `DEC` record kind; existing gates remain unchanged.
- Missing or expired authorization and mismatched delegated registry evidence
  block covered work. The template never references an undelivered validator
  as if it were installed and never asserts automated enforcement beyond the
  existing dispatch implementation.
- The network guidance handles IPv4 and IPv6 loopback, wildcard/non-loopback,
  unresolved variables, exact service/port exception matching, and the explicit
  no-published-port case. Examples are decision examples, not executable tests
  of a nonexistent validator.
- Project-specific ports and decision IDs do not appear in the template rows.
  A project-authored gate file survives an upgrade conflict; test the existing
  protection using its decision classifier or isolated upgrade fixture.
- Run the applicable variant claims, template validation, skill-graph and
  targeted tests. Document any warnings or unavailable checks. Validate the
  exact effective scaffold contents without altering a live project.

## Trade-offs

Machine enforcement would offer stronger assurance but requires delivering a
real portable checker and changing dispatch/deployment integration. This design
honestly records a PM-operated decision and leaves such enforcement for a
separate scoped change. Fixed default ports or copied decisions would be easy
but would authorize unrelated deployments; they are rejected.

## Platform impact

| Platform | Impact |
|---|---|
| Claude Code | Uses the shared co-security decision and guidance; no hook change. |
| Antigravity / Gemini | Uses the same platform-neutral decision and guidance; no hook change. |
| Codex and Hermes | Uses the same platform-neutral decision and guidance; no hook change. |
| `templates/common` | No change: the proposal is specific to the co-security variant. |

## Accessibility and preview

This is a structured configuration and operator-guidance change. It introduces
no user interface; visual breakpoint previews do not apply.
