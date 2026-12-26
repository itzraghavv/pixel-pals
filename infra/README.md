# Infrastructure

## Local

`docker compose up --build -d` from the repository root starts everything; see the [README](../README.md).

| URL | Service |
|-----|---------|
| `http://localhost:8000` | Caddy: web, `/api`, `/ws`, `/livekit` |
| `localhost:7880`, `:7881`, `:7882/udp` | LiveKit: signalling, media over TCP, media over UDP |
| `http://localhost:8080`, `:8081` | API and first realtime node, directly |
| `http://localhost:9000` | Object storage |
| `http://localhost:3030` | Grafana (monitoring only) |
| `http://localhost:9090` | Prometheus (monitoring only) |

**Live reload:** copy `backend/.env.example` to `backend/.env`, set `JWT_SECRET`, run `pnpm install`, then `make dev`. It needs Go, Node 24, pnpm and Make. The Go services rebuild on change, and Next.js runs on `http://localhost:3000`. Stop the containers that use the same ports first: `docker compose stop api realtime-a`.

**Monitoring:** `make observe`, or set `OTEL_EXPORTER_OTLP_ENDPOINT=http://tempo:4318` and run `docker compose --profile observability up --build -d`. Grafana has a Pixel Pals dashboard and API traces with their SQL queries. Logs include `trace_id`. Prometheus evaluates the [alert rules](prometheus/alerts.yml) but sends no notifications.

If you used the old MinIO setup, its volume is left behind; files in it are not migrated.

## Production

One server running [compose.prod.yaml](compose/compose.prod.yaml). This has been tested locally, not on a real server.

1. Point a domain at a server with Docker. Open ports 80 and 443.
2. Create an R2 or S3 bucket with public reads. Allow `GET` and `PUT` with `Content-Type` from your domain in its CORS rules.
3. Run the **Images** workflow from the GitHub Actions tab. It scans and publishes images tagged with the commit SHA.
4. On the server, clone the repository, copy `infra/compose/.env.example` to `infra/compose/.env` and fill it in. If the packages are private, run `docker login ghcr.io`.
5. Run `infra/scripts/deploy.sh <commit-sha>`. It pulls the images, saves a backup, migrates and starts the services.

To roll back the images, deploy an earlier SHA. Migrations are not reversed.

For the first admin, sign up in the app, then run from `infra/compose`:

```sh
docker compose --env-file .env --env-file .release -f compose.prod.yaml run --rm --entrypoint /palsctl migrate promote-admin <username>
```

### Voice and video

Optional, and not yet tried on a real server. No outside account is needed.

1. In `.env`, set `COMPOSE_PROFILES=av`, `LIVEKIT_API_KEY` to any name and `LIVEKIT_API_SECRET` to at least 32 random characters.
2. Open 7881/tcp, 7882/udp and 3478/udp on the server's firewall, then deploy.
3. Test a call between two different networks, one of them a mobile hotspot.

LiveKit finds the server's public address with a public STUN server. Its built-in TURN listens on UDP only here. Networks that block all UDP fall back to TCP on 7881; networks that allow only 443 need TURN over TLS, which takes its own domain and certificate ([LiveKit's deployment guide](https://docs.livekit.io/home/self-hosting/deployment/)).

### Backups

The `backup` service saves a dump to `BACKUP_DIR` when it starts and every 24 hours, and deletes dumps older than seven days. Copy that folder off the server as well.

To restore, stop the app and load a dump into the empty or existing database. **This replaces current data.** From `infra/compose`:

```sh
alias dc='docker compose --env-file .env --env-file .release -f compose.prod.yaml'
dc stop api realtime-a realtime-b
dc run --rm --no-deps backup pg_restore --clean --if-exists --exit-on-error --no-owner -d pals /backups/<file>.dump
dc up -d
```
