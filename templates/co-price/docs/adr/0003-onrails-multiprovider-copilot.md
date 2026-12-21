---
status: "Accepted"
---

# ADR-0003: On-Rails Multi-Provider AI Copilot Without LLM SDKs

**Status**: Accepted
**Date**: 2026-08-25
**Deciders**: pm, lead-architect, core-engine-dev, security-auditor

## Context

The consulting evolution (v10.1) requires an AI copilot that interprets simulation
results and advises on pricing. Two hard constraints shape the design:

1. **Financial integrity**: LLMs are probabilistic; this platform's credibility rests
   on deterministic, auditable numbers (double-entry engine, `[Ref:]` harness).
   Industry practice for regulated financial AI ("on-rails" architectures) is
   unanimous: the model never computes figures — a deterministic engine does, and
   generated text must cite only engine-produced values.
2. **Minimal dependency surface**: the project values small audit scope; adding
   heavyweight SDKs increases supply-chain risk (cf. workspace security policy).

Multi-provider resilience was also required: claude, gemini, codex, z.ai, and
deepseek, with automatic failover.

## Decision

### Transport: self-built adapter, zero new dependencies
`src/lib/ai/*` implements a provider registry over plain `fetch`:
- Flat single-provider env config `PRICE_AI_PROVIDER|API_KEY|BASE_URL|MODEL` (renamed `CO_PRICE_LLM_*` per ADR-0091, 2026-09-26),
  Zod-validated at load (see Amendment below); base URL/model default from the
  provider registry.
- OpenAI-compatible wire format reused for codex/zai/deepseek; native adapters for
  Anthropic Messages API and Google Generative Language API.
- Ordered failover with per-provider **circuit breaker** (closed/open/half-open,
  `Retry-After` respected), error taxonomy (Config/Transient/Contract/Stream),
  end-to-end deadline budgeting, capability contracts for structured output,
  and abort propagation. Failover only before first streamed byte.

### Integrity: on-rails principles
- **Computation ledger**: every engine figure gets a `calc_id`; the copilot prompt
  receives the ledger menu, never raw authority to invent numbers.
- **Critic gate**: post-generation check blocks any response citing untraceable
  numbers; one regeneration, then fail.
- **Prompt-injection defense**: simulation state injected strictly as delimited data.
- **Language guard**: diagnostic register, certainty-overstatement banned,
  disclaimers mandatory; client-facing artifacts pass a human gate.
- **servedBy metadata** on every response; keys are never logged.

## Alternatives Considered

- **Vercel AI SDK**: fastest to build, but adds framework lock-in and dependency
  weight against project principles ("Simplicity First").
- **Official per-vendor SDKs ×3+**: triples audit surface and maintenance drift.
- **LLM-computes-everything chatbot**: rejected — unacceptable in a financial
  advisory context (fabricated figures read exactly as fluently as correct ones).

## Consequences

- ~6 focused modules + SSE parsing to own (~few hundred lines) in exchange for a
  minimal, fully auditable transport.
- New providers join by config (baseURL/model/key), not code — deepseek-class
  OpenAI-compatible vendors require no logic changes.
- Verification skill `copilot-onrails-audit` owns fallback drills, ledger
  trace-rate checks, and injection vectors.

## Amendment (2026-09-12): flat env surface

The env contract was simplified from 13 per-provider variables
(`PRICE_PROVIDER`, `PRICE_FALLBACK_PROVIDERS`, `PRICE_{P}_API_KEY|MODEL|BASE_URL`)
to four (`PRICE_AI_PROVIDER`, `PRICE_AI_API_KEY`, `PRICE_AI_BASE_URL`,
`PRICE_AI_MODEL`; renamed `CO_PRICE_LLM_*` per ADR-0091, 2026-09-26). The `PriceAiEnv` contract, ordered failover, and circuit
breakers are unchanged runtime capabilities — the env currently exposes a
single active provider (chain length 1). Registry defaults
(`PROVIDER_REGISTRY`) cover base URL and model, so only the provider and its
API key are required. Re-expanding the env surface (e.g. fallback provider
keys) can reuse the existing contract without transport changes.

## Amendment (2026-12-09): critic gate wired at the route

The Decision's critic gate ("post-generation check blocks any response citing
untraceable numbers; one regeneration, then fail") was stated but not executed:
`criticReview` had no production caller and `POST /api/copilot/chat` forwarded
provider deltas directly to the client, so an untraceable figure could reach the
user as a normal answer.

As built, the route now buffers the provider stream and runs `criticReview`
before emitting any answer byte:

1. `meta` (`servedBy`, `model`) is emitted first; the answer is held.
2. On `!ok`, exactly one regeneration runs with the `buildCriticCorrection`
   system message appended to the conversation.
3. If the second verdict still fails, an `error` frame is sent and neither
   `delta` nor `done` is emitted — the unverified answer is never delivered.
4. A verified answer is emitted as a single `delta` followed by `done`.

Context numbers (horizon year, month indexes, small counts 0–12) are passed as
`allowedNumbers`; every other number must resolve to a ledger entry. The
`copilot-onrails-audit` skill (Decision Consequences) owns the drills, including
the route-level refusal proof in `src/__tests__/ai/copilot_critic_gate.test.ts`.
Design: `docs/designs/2026-12-09-copilot-critic-gate-closure-design.md`.
