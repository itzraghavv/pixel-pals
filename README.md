# Pixel Pals test

A small realtime 2D world where position provides context: walk up to people and chat with whoever is nearby. This is an infrastructure and learning project built around a Go HTTP API, a stateful realtime service, and a Next.js client.

The HTTP API and realtime service cover accounts, spaces, movement and presence, plus space, nearby and direct text chat with space history. The web client covers accounts, spaces, the live world, chat, a layout editor and the admin catalogue. Voice and video with the people nearby are optional and off until [LiveKit is turned on](infra/README.md#voice-and-video). See [how it works](apps/docs/README.md) for the overall picture.

## Run it

Requires Docker Compose. Copy [.env.example](.env.example) to `.env`, set `JWT_SECRET` and `SEED_PASSWORD`, then:

```sh
docker compose up --build -d
docker compose run --rm seed
```

Open `http://localhost:8000`. Caddy serves the web app, the API under `/api` and realtime at `/ws` on that one origin, as in production. The seed command creates `demo-admin` and `demo-user` with your `SEED_PASSWORD`. All ports bind to loopback, and the credentials in `compose.yaml` are for local development only.

- [Backend runbook](apps/backend/README.md): API behavior, realtime protocol and tests.
- [Web client guide](apps/web/README.md): code layout, tests and sprite format.
- [Infrastructure runbook](infra/README.md): live reload, monitoring, deployment and backups.

- [OpenAPI 3.1 contract](apps/backend/api/openapi.yaml)
- [Generated frontend API types](apps/web/lib/api/schema.d.ts)
- [Backend CI](.github/workflows/backend.yml)

## Repository

- `apps/backend/`: Go HTTP API and WebSocket service, generated SQL, migrations and admin CLI.
- `apps/web/`: Next.js and Phaser client.
- `apps/docs/`: how the project works and why it is built this way.
- `infra/`: Caddy, monitoring, production Compose file and scripts.
- `packages/`: shared ESLint and TypeScript configuration.

Development needs Node 24+, pnpm 11.25.0 and Go 1.25.1+. Install with `pnpm install`. Turborepo then runs these from the root across the Go backend and the web app, and skips whatever has not changed:

```sh
pnpm build
pnpm lint
pnpm check-types
pnpm test
```

Add `--filter=web` or `--filter=backend` to run one of them; the web app alone does not need Go. `make dev` starts everything with [live reload](infra/README.md#local).
