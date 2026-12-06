# Design: Acceptance-surface doctrine — every deliverable names the judgment that proves it is usable, and that judgment must exist in the chain

- **Spec ID**: 2026-11-07-acceptance-surface-doctrine-design
- **Date**: 2026-11-07
- **Status**: Archived 2026-12-07 — rejected as a standalone doctrine (DEC-20261207-02; architect, PM Gateway dispatch). Its per-class obligation is already carried by adopted gates — ADR-0070 (UI preview), the `pptx-export` Hard Boundaries plus deck-rebase D7 (PPTX human open), computational integrity (CONSTITUTION §8.13), and `2026-12-06-ticket-completion-evidence-design` (closure evidence) — and no governance home or gate for a general rule was ever established. See §7.
- **Origin**: Deck Quality Review #2 (Projects/co-work/memory/meeting-2026-11-06-deck-review-2.md), Proposal Q3 — owner technical-writer
- **Related design**: docs/designs/2026-11-06-deck-emitter-ppt-master-rebase-design.md (its D7 closes the PPTX instance of the general problem; this doc formalizes the general rule)
- **Owner**: technical-writer (PM Gateway dispatch)

## 1. Problem — the motivating incident

The deck delivery of 2026-11-05 failed in real PowerPoint **while every gate
in the chain passed**. The hand compiler produced eight classes of
PowerPoint-invalid output across three days; the compressed chronology:

1. Connector DrawingML malformed → repair prompt on every deck with lines (v1.4.1).
2–6. notesSlide GUID leak, placeholder `cNvPr id=0`, duplicate shape ids,
   missing `p:notesMasterIdLst`, incomplete notesSlide rels (v1.5.0).
7–8. theme namespace error, illegal `p:notesMasterId` attribute (v1.5.1).
   Terminal round: notesMaster `spTree` rebuilt to a python-pptx reference
   model (v1.6.0) — then the whole emitter was replaced by ppt-master (rebase design).

Every intermediate state passed every existing gate: ECMA-376 XSD-clean
(`xmllint --schema`), structural verifier 0/0, python-pptx open, and 100/100
visual acceptance of rendered previews. **None of these validated the real
acceptance surface — "does the receiving application open and use the
artifact."** All checks ran maker-side (structure / content / rendering
proxies); the receiver-side check count was zero. Golden tests compared the
compiler's output to the compiler's own expectations — self-review perfected.

The failure is a **perspective bias, not an absence of verification**: a
deliverable was called "delivered" on proxy evidence while the one judgment
that defines delivery had no check in the chain. Where automation was
impossible (PowerPoint automation is TCC-blocked here), the un-automatable
check was never converted into a human procedure — it was silently dropped.

**Anti-pattern (named)**: *maker-side proxy passing ≠ acceptance* —
well-formed + rendering correctly + visually accepted + yet unopenable.

## 2. Doctrine

For **every** deliverable type, the delivery chain MUST satisfy three rules:

### D1 — Define the acceptance surface

The chain must state the **acceptance surface**: the concrete judgment
"the receiving party can open, use, and consume the artifact" — stated in
receiving-party terms, never as a maker-side proxy. Proxies (schema checks,
structural verifiers, rendered previews, library opens) are useful
engineering evidence but are **not** the surface; "opens via repair" is not
acceptance (repair rebuilds the file and may damage native structures).

### D2 — Name the oracle

The chain must name the **oracle**: who or what performs the surface
judgment. Exactly three oracle kinds are recognized:

| Oracle kind | Description | Example |
|---|---|---|
| In-pipe validator | a deterministic tool run inside the pipeline | pptx_opc_validation + pptx_delivery_check |
| Automated harness | an external executing environment driven in CI or post-build | headless browser smoke test; open-with-library check |
| Human step | a named procedure performed by a person, recorded in the delivery checklist | "user opens in real PowerPoint" |

### D3 — Require the oracle in the chain

A deliverable whose acceptance surface has **no oracle in its delivery
chain is blocked from "delivered" status** — regardless of how many proxy
gates pass. Where automation is impossible, D3 requires converting the gap
into a named human step in the delivery checklist (procedure, not silence).
The default for any type not covered below, or for an oracle that cannot be
automated in this environment, is the **human step** — never an implicit skip.

### Initial deliverable-type table (extensible — add rows by design-doc amendment)

| Deliverable type | Acceptance surface | Oracle |
|---|---|---|
| PPTX deck | PowerPoint opens and renders without repair prompts | In-pipe: ppt-master `pptx_opc_validation` + `pptx_delivery_check`; final: human open in real PowerPoint (delivery checklist step; pptx-export skill Hard Boundaries) |
| PDF | Viewer opens; all pages render | In-pipe: generator postflight; final: human spot-check |
| Markdown report | Reader consumes it; links resolve | Link checker (automated); human read |
| Data file (xlsx / json) | Consuming tool parses without coercion errors | Open-with-library check (e.g. python-pptx / openpyxl / strict JSON parse) |
| Web / HTML | Browser renders; all assets load | Headless browser smoke test; human review |
| Skills / docs in repo | Validators pass; consumers (agents, loaders, links) resolve | Existing audit gates (`audit.ts`, `validate-templates.ts`, `validate-skills.ts`) |

The table is the doctrine's registry: a new deliverable type ships with a
row, or falls back to the D3 human-step default until one exists.

## 3. Integration points

| Touchpoint | Change | Owner |
|---|---|---|
| Delivery checklist (project-coordinator template) | Gains a mandatory **"acceptance surface confirmed"** field — the surface + oracle (D1/D2) and the oracle's result (D3). A delivery with the field empty or oracle-absent cannot be marked delivered. | project-coordinator |
| pptx-export skill | Already carries the human-open step (Hard Boundaries: final PowerPoint-open proof is the user-side manual open, standing no-Office-tooling policy) — cited as the working exemplar of D3. **No change in this spec**; the skill's parallel rebase work owns its own doc. | deck-builder (parallel; out of scope here) |
| Research / doc chains (report-render, xlsx-author, research-report families) | Cite this doctrine in their delivery steps: their surfaces are the table rows above; most already have in-pipe oracles and need only the checklist field. | technical-writer (follow-up documentation round) |
| Rebase design §6 / D7 | Unchanged — it is the PPTX instance of this doctrine and predates it; this doc references it, not vice versa. | — |

## 4. Verification plan

1. **Doc-reference audit** — each deliverable-producing skill (pptx-export,
   xlsx-author, report-render, research-report, and their per-domain mirrors)
   is checked to cite its acceptance surface + oracle per the table. A skill
   with no citation is a finding, filed and fixed in the follow-up
   documentation round (§3).
2. **Spot-check on next deliveries** — the next two real deliveries of any
   type must show a filled "acceptance surface confirmed" field in the
   delivery checklist; a blocked-status exercise is acceptable evidence if
   no delivery lands soon.
3. **Registry consistency** — the deliverable-type table here and the
   delivery-checklist template stay in sync; amendments to one cite the other.

## 5. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Doctrine drift — surface/oracle rows age as skills change | Verification item 1 re-run on the quarterly skill review (AGENTS.md §10 cadence); table amendments ride the same design-doc process |
| Oracle absence for exotic deliverable types (no validator, no harness, automation blocked) | D3 default: named human step in the delivery checklist — the gap becomes procedure, never a silent skip |
| Checklist field becomes a rubber stamp | The field must name the oracle AND record its result; project-coordinator blocks "delivered" status otherwise |
| Scope creep — doctrine re-litigates the PPTX fix already implemented | This doc is deliberately doctrine-only: no code, no gate scripts, no changes to scripts/deck/** or the pptx-export skill (owned by the parallel Phase 2 work) |

## 6. References

- Projects/co-work/memory/meeting-2026-11-06-deck-review-2.md (Proposal Q3, dissent record)
- docs/designs/2026-11-06-deck-emitter-ppt-master-rebase-design.md (D7 verification posture — the PPTX instance)
- Projects/co-work/.agents/skills/pptx-export/SKILL.md (Hard Boundaries — human-open exemplar)
- docs/adr/0074 (Design Gate), AGENTS.md §7 (source attribution, computational integrity)

## 7. Disposition — 2026-12-07 (T-20261207-004)

**Ruling: archived (not adopted as a standalone doctrine). Deciding role: architect, PM Gateway dispatch. Decision record: DEC-20261207-02.**

Investigated in full on 2026-12-07:

- **No governance document carries the doctrine.** The words "acceptance surface", "oracle", or the D1–D3 rules appear in no ADR, no constitution section, no skill body, and no agent template. The only occurrences are this design and the CHANGELOG entry that registered it.
- **No gate implements it.** No script or validator reads a deliverable type, asks for an acceptance surface, or blocks "delivered" status on a missing oracle. The design's own §5 states it was deliberately doctrine-only, with no code and no gate scripts.
- **Its proposed integration points never landed.** The §3 delivery checklist field ("acceptance surface confirmed") does not exist in `templates/co-work/agents/project-coordinator.md`; no research/doc skill cites the doctrine; the verification plan in §4 was never run.

Why archive rather than adopt.

1. **The per-class obligation is already carried by adopted, enforced gates**, so a second general rule would duplicate them without adding enforcement:
   - UI deliverables — ADR-0070 (`docs/adr/0070-ui-preview-verification.md`, CONSTITUTION §8.16): user-facing UI work "is not complete until the UI was verified in a rendered preview" with recorded evidence. This is D1–D3 for the UI class, adopted and enforceable.
   - PPTX deliverables — `templates/co-work/skills/pptx-export/SKILL.md` Hard Boundaries: "no delivery without their delivery check `passed` + OPC `0`", and "the final PowerPoint-open proof remains the user-side manual open". This is the D3 human-step default for the motivating class, implemented.
   - Numeric deliverable content — CONSTITUTION §8.13 computational integrity (outputs from executed code, not model arithmetic).
   - Work-closure evidence — `docs/designs/2026-12-06-ticket-completion-evidence-design.md` (implemented): every `done` transition records a `<check> → <outcome>` line, and `doctor` reports closures that carry none. This is the general "the judgment must exist in the chain" obligation at the closure boundary.
   - Repo docs/skills — existing `audit.ts`, `validate-templates.ts`, `validate-skills.ts` gates (the design's own table row for this class).
2. **The motivating defect is fixed by a different, implemented design.** The 2026-11-06 deck-rebase design (D7) plus the ppt-master emitter replaced the hand compiler that produced the invalid PowerPoint output; the doctrine was proposed as a generalization after the concrete fix was already owned elsewhere.
3. **Adoption would create a rule with no home and no gate** — exactly the failure mode this repo treats as a defect (a documented obligation nothing exercises). The design itself names consequences it cannot guarantee ("the checklist field blocks delivered status") without an owner who built the field.

Reopen condition: if a future decision charters a *machine* gate for acceptance surfaces across deliverable types (not a prose doctrine), register a new design that specifies the gate and its enforcement point; this document is the historical motivation, not the rule. The doctrine's per-class rows remain useful as a checklist reference and are preserved here.

