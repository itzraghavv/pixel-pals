# 6. SeaweedFS for local object storage

**Status:** Accepted · 2026-12-22

## Context

The MinIO images the project used can no longer be pulled from Quay or Docker Hub, which broke CI and new local setups.

## Decision

Use SeaweedFS locally and in CI. `palsctl init-storage` creates the bucket and its CORS rules through the S3 API.

## Consequences

Presigned size and type limits, public reads and browser uploads pass against it. Production still uses R2 or S3.
