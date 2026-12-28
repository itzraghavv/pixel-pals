# Infrastructure

## Local

`docker compose up --build -d` from the repository root starts the app; see the [README](../README.md).

| URL | Service |
|-----|---------|
| `http://localhost:8000` | Caddy: web, `/api`, `/ws`, `/livekit` |
| `localhost:7880`, `:7881`, `:7882/udp` | LiveKit, if on: signalling, media over TCP, media over UDP |
| `http://localhost:8080`, `:8081` | API and first realtime node, directly |
| `http://localhost:9000` | Object storage |
| `http://localhost:3030` | Grafana (monitoring only) |
| `http://localhost:9090` | Prometheus (monitoring only) |

**Live reload:** copy `apps/backend/.env.example` to `apps/backend/.env`, set `JWT_SECRET`, run `pnpm install`, then `make dev`. It needs Go, Node 24, pnpm and Make. The Go services rebuild on change, and Next.js runs on `http://localhost:3000`. Stop the containers that use the same ports first: `docker compose stop api realtime-a`.

**Voice and video** are off by default. Set `COMPOSE_PROFILES=av`, `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET` in `.env`, then run `docker compose up -d`. With `make dev`, set the key and secret in `apps/backend/.env` instead.

**Monitoring:** `make observe`, or set `OTEL_EXPORTER_OTLP_ENDPOINT=http://tempo:4318` and run `docker compose --profile observability up --build -d`. Grafana has a Pixel Pals dashboard and API traces with their SQL queries. Logs include `trace_id`. Prometheus evaluates the [alert rules](prometheus/alerts.yml) but sends no notifications.

If you used the old MinIO setup, `make up` removes its container, or run `docker compose up -d --remove-orphans`. Its volume is left behind; files in it are not migrated.

## Production

One server running [compose.prod.yaml](compose/compose.prod.yaml). This has been tested locally, not on a real server.

1. Point a domain at a server with Docker. Open ports 80 and 443.
2. Create an R2 or S3 bucket with public reads. Allow `GET` and `PUT` with `Content-Type` from your domain in its CORS rules.
3. Run the **Images** workflow from the GitHub Actions tab. It scans and publishes images tagged with the commit SHA.
4. On the server, clone the repository, copy `infra/compose/.env.example` to `infra/compose/.env` and fill it in. If the packages are private, run `docker login ghcr.io`.
5. Check out the commit you are deploying, so the Compose file, Caddyfile and scripts match its images: `git fetch && git checkout <commit-sha>`.
6. Run `infra/scripts/deploy.sh <commit-sha>`. It pulls the images, saves a backup, migrates, starts the services and waits until the API and realtime are ready. If one never is, the script prints its logs and fails.

To roll back, check out and deploy an earlier SHA. Migrations are not reversed.

Browsers load images only from `ASSET_ORIGINS`. An avatar, element or thumbnail whose image is on another site is accepted by the API but does not appear, so upload images instead of linking to them.

For the first admin, sign up in the app, then run from `infra/compose`:

```sh
docker compose --env-file .env --env-file .release -f compose.prod.yaml run --rm --entrypoint /palsctl migrate promote-admin <username>
```

Then sign out and in again, choose **Open the catalogue** and add at least one avatar. Until there is one, nobody else can get past the avatar page.

### Voice and video

Optional, and not yet tried on a real server. No outside account is needed.

1. In `.env`, set `COMPOSE_PROFILES=av`, `LIVEKIT_API_KEY` to any name and `LIVEKIT_API_SECRET` to at least 32 random characters.
2. Open 7881/tcp, 7882/udp and 3478/udp on the server's firewall, then deploy.
3. Test a call between two different networks, one of them a mobile hotspot.

LiveKit finds the server's public address with a public STUN server. Its built-in TURN listens on UDP only here. Networks that block all UDP fall back to TCP on 7881; networks that allow only 443 need TURN over TLS, which takes its own domain and certificate ([LiveKit's deployment guide](https://docs.livekit.io/home/self-hosting/deployment/)).

### A second realtime node

One node is enough for a small app, and is the default. In the load test two instances carried 1,000 people. To add the second, locally or in production:

1. In `.env`, add `scale` to `COMPOSE_PROFILES` (`av,scale` to keep voice and video) and set `REALTIME_NODES=realtime-a:8081 realtime-b:8081`. Set both or neither: a listed node that is not running makes its spaces unreachable.
2. Locally, run `docker compose up -d`, then `docker compose restart realtime-a`. In production, deploy again. Everyone is disconnected for a moment and reconnects to the right node.
3. If you use the monitoring profile, add the node to [prometheus.yml](prometheus/prometheus.yml).

To go back to one node, run `docker compose rm -sf realtime-b`, undo the settings and repeat step 2.

### Backups

The `backup` service saves a dump to `BACKUP_DIR` when it starts and every 24 hours, and deletes dumps older than seven days. Copy that folder off the server as well. Running focus timers, weekly focus rankings and replay recordings are kept in Redis, on its own volume; they survive a restart or `docker compose down`, but are not part of the dumps.

To restore, stop the app, recreate the database and load a dump into it. **This replaces current data.** The load is one transaction, so a failed restore leaves an empty database and can be repeated. From `infra/compose`:

```sh
alias dc='docker compose --env-file .env --env-file .release -f compose.prod.yaml'
dc stop api realtime-a # and realtime-b, if you run it
dc run --rm --no-deps backup dropdb --if-exists --force pals
dc run --rm --no-deps backup createdb pals
dc run --rm --no-deps backup pg_restore --exit-on-error --single-transaction --no-owner -d pals /backups/<file>.dump
dc up -d
```
