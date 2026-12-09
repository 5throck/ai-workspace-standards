---
status: Accepted
implements:
  - src/db.ts
verified_by:
  - tests/db.test.ts
---

# 0001 - Use PostgreSQL as Primary Database

**Date**: 2026-01-15
**Status**: Accepted
**Deciders**: PM / Architect / User

## Context

The project requires persistent storage for user accounts, session data, and application records.
We need a database that supports ACID transactions, complex queries, and can scale to ~100k records
in the first year. The team has existing PostgreSQL expertise. SQLite was considered for simplicity
but ruled out due to concurrent write limitations.

## Decision

We will use **PostgreSQL 16** as the primary relational database, accessed via SQLAlchemy ORM
(Python) with Alembic for schema migrations. Connection pooling via `psycopg2` with a pool size
of 5–20 connections depending on environment.

## Consequences

### Positive
- Full ACID compliance - safe for financial and user-sensitive data.
- Rich query capabilities (JSONB, full-text search, window functions).
- Well-supported by the team and by deployment platforms (Railway, Render, AWS RDS).

### Negative / Trade-offs
- Requires a running Postgres instance for local development (Docker Compose added).
- More operational overhead than SQLite for simple deployments.

### Neutral
- Adds `psycopg2-binary`, `sqlalchemy`, and `alembic` to project dependencies.
- Schema migrations are versioned in `alembic/versions/` - must be run on each deploy.

## Implementation

The connection factory lives in `src/db.ts`; `alembic/env.py` wires the migration environment.

## Verification

`tests/db.test.ts` covers connect, pool exhaustion and migration ordering.

<!--
Accepted ADRs must point at their implementation so template readiness (criterion
R12 `adr-implementation`, ADR-0117) can verify the decision actually shipped.
Declare paths with frontmatter `implements:` / `verified_by:`, or with the
`## Implementation` / `## Verification` sections above. A backticked
repo-relative path anywhere in the body is the fallback. See docs/adr/README.md.
-->
