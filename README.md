# Pixel Pals test 

A small realtime 2D world where position provides context: walk up to people and chat with whoever is nearby. This is an infrastructure and learning project built around a Go HTTP API, a stateful realtime service, and a Next.js client.

The HTTP API and realtime service implement their P0/P1 scope, including space, nearby and direct text chat with space history. The web client covers accounts, spaces, the live world, chat, a layout editor and the admin catalogue. Voice and video with the people nearby are optional and off until a [LiveKit server is set up](infra/README.md#voice-and-video). See the [product requirements](apps/docs/PRD.md) and [roadmap](apps/docs/06-roadmap.md).

## Run it

Requires Docker Compose. Copy [.env.example](.env.example) to `.env`, set `JWT_SECRET` and `SEED_PASSWORD`, then:

```sh
docker compose up --build -d
docker compose run --rm seed
```

Open `http://localhost:8000`. Caddy serves the web app, the API under `/api` and realtime at `/ws` on that one origin, as in production. The seed command creates `demo-admin` and `demo-user` with your `SEED_PASSWORD`. All ports bind to loopback, and the credentials in `compose.yaml` are for local development only.

- [Backend runbook](backend/README.md): API behavior, realtime protocol and tests.
- [Web client guide](apps/web/README.md): code layout, tests and sprite format.
- [Infrastructure runbook](infra/README.md): live reload, monitoring, deployment and backups.

- [OpenAPI 3.1 contract](backend/api/openapi.yaml)
- [Generated frontend API types](apps/web/lib/api/schema.d.ts)
- [Backend CI](.github/workflows/backend.yml)

## Repository

- `backend/`: Go HTTP API and WebSocket service, generated SQL, migrations and admin CLI.
- `apps/web/`: Next.js and Phaser client.
- `apps/docs/`: product requirements and documentation app starter.
- `infra/`: Caddy, monitoring, production Compose file and scripts.
- `packages/`: shared UI, ESLint and TypeScript configuration.

Frontend tooling requires Node 24+ and pnpm 11.25.0. Install with `pnpm install`; see the [web client guide](apps/web/README.md). The existing workspace scripts remain available in `package.json`.
