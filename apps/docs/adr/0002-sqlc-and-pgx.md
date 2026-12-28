# 2. sqlc and pgx instead of an ORM

**Status:** Accepted · 2026-12-22

## Context

Queries are few and need explicit transactions and locking.

## Decision

Write SQL in `apps/backend/queries`, generate typed Go with sqlc and run it on pgx.

## Consequences

Queries are checked against the migrations at generation time. Generated code is committed and must be regenerated after changes.
