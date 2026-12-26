# 1. Go monorepo with two binaries

**Status:** Accepted · 2026-12-22

## Context

The API is stateless; realtime holds rooms in memory. They scale and restart differently but share auth, storage access and configuration.

## Decision

One Go module builds `api` and `realtime` as separate images.

## Consequences

Shared code cannot drift between services. A shared change rebuilds both images.
