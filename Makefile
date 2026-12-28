# Go targets read apps/backend/.env (copy apps/backend/.env.example) when it exists. Values already
# set in the shell win, so `DATABASE_URL=... make migrate` works.
$(foreach name,$(shell sed -n 's/^\([A-Za-z_][A-Za-z0-9_]*\)=.*/\1/p' apps/backend/.env 2>/dev/null),\
	$(eval $(name) ?= $(shell sed -n 's/^$(name)=//p' apps/backend/.env)))
export

.PHONY: up down observe dev dev-api dev-realtime dev-web api realtime test lint migrate seed generate infra
up:
	docker compose up --build -d --remove-orphans
down:
	docker compose down --remove-orphans
observe:
	OTEL_EXPORTER_OTLP_ENDPOINT=http://tempo:4318 docker compose --profile observability up --build -d
dev: infra migrate
	pnpm exec turbo run dev dev:api dev:realtime --env-mode=loose
dev-api:
	pnpm --filter backend dev:api
dev-realtime:
	pnpm --filter backend dev:realtime
dev-web:
	pnpm --filter web dev
api:
	cd apps/backend && go run ./cmd/api
realtime:
	cd apps/backend && go run ./cmd/realtime
test:
	cd apps/backend && go test -race ./...
lint:
	pnpm lint
migrate:
	cd apps/backend && go run ./cmd/palsctl migrate
seed:
	cd apps/backend && go run ./cmd/palsctl seed
generate:
	cd apps/backend && go run github.com/sqlc-dev/sqlc/cmd/sqlc@v1.29.0 generate
	pnpm dlx openapi-typescript@7.6.1 apps/backend/api/openapi.yaml -o apps/web/lib/api/schema.d.ts
infra:
	docker compose up -d --wait postgres redis storage
	$(if $(LIVEKIT_API_KEY),docker compose up -d livekit)
	docker compose up storage-init
