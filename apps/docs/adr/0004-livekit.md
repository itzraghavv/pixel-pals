# 4. LiveKit for audio and video

**Status:** Accepted · 2026-12-22

## Context

Proximity A/V needs an SFU beyond a handful of people.

## Decision

Use LiveKit, self-hosted. See [how to turn it on](../../../infra/README.md#voice-and-video).

## Consequences

It runs as one more container, behind the optional `av` profile, and needs three more ports open. LiveKit Cloud would avoid that but needs an account.
