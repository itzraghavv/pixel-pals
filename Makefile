# Go targets read backend/.env (copy backend/.env.example) when it exists. Values already
# set in the shell win, so `DATABASE_URL=... make migrate` works.
$(foreach name,$(shell sed -n 's/^\([A-Za-z_][A-Za-z0-9_]*\)=.*/\1/p' backend/.env 2>/dev/null),\
	$(eval $(name) ?= $(shell sed -n 's/^$(name)=//p' backend/.env)))
export

AIR := go run github.com/air-verse/air@v1.62.0 -build.bin
.PHONY: up down observe dev dev-api dev-realtime dev-web api realtime test lint migrate seed generate infra
up:
	docker compose up --build -d --remove-orphans
down:
	docker compose down --remove-orphans
observe:
	OTEL_EXPORTER_OTLP_ENDPOINT=http://tempo:4318 docker compose --profile observability up --build -d
dev: infra migrate
	$(MAKE) -j3 dev-api dev-realtime dev-web
dev-api:
	cd backend && $(AIR) ./tmp/api -build.cmd "go build -o ./tmp/api ./cmd/api" -build.exclude_dir tmp
dev-realtime:
	cd backend && $(AIR) ./tmp/realtime -build.cmd "go build -o ./tmp/realtime ./cmd/realtime" -build.exclude_dir tmp
dev-web:
	pnpm --filter web dev
api:
	cd backend && go run ./cmd/api
realtime:
	cd backend && go run ./cmd/realtime
test:
	cd backend && go test -race ./...
lint:
	cd backend && golangci-lint run ./...
	pnpm lint
migrate:
	cd backend && go run ./cmd/palsctl migrate
seed:
	cd backend && go run ./cmd/palsctl seed
generate:
	cd backend && go run github.com/sqlc-dev/sqlc/cmd/sqlc@v1.29.0 generate
	pnpm dlx openapi-typescript@7.6.1 backend/api/openapi.yaml -o apps/web/lib/api/schema.d.ts
infra:
	docker compose up -d --wait postgres redis storage
	$(if $(LIVEKIT_API_KEY),docker compose up -d livekit)
	docker compose up storage-init
