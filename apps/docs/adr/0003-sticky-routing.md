# 3. Sticky routing for realtime scaling

**Status:** Accepted · 2026-12-22 · Since 2026-12-26 one node is the default and the second is optional

## Context

A space needs one authoritative room, even with several nodes.

## Decision

Caddy hashes `spaceId` to choose a node. Redis carries only layout updates. There is no failover: if a node dies, its spaces wait for it to restart.

## Consequences

Clients recovered in under a second when a node was killed locally. Failing over instead would split a space between nodes when the first node returned. A node that stays down makes its spaces unavailable, and changing the number of nodes requires restarting realtime.
