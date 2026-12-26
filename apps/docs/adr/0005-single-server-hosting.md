# 5. One server with Docker Compose for hosting

**Status:** Accepted · 2026-12-22

## Context

The options were Fly.io or a small VPS. Cost should stay near zero, and routing by `spaceId` must work in production.

## Decision

Run `infra/compose/compose.prod.yaml` on one VPS, behind Caddy with automatic TLS.

## Consequences

Production uses the same routing as local development. One server is a single point of failure, and backups must also be copied off it.
