#!/bin/sh
# Deploy a published image tag on the server: infra/scripts/deploy.sh <git-sha>
set -eu
[ $# -eq 1 ] || { echo "usage: $0 <image-tag>" >&2; exit 2; }
cd "$(dirname "$0")/../compose"
export TAG="$1"
compose() { docker compose --env-file .env -f compose.prod.yaml "$@"; }
compose config --quiet
compose pull
compose up -d --wait postgres redis
# Back up before migrating; a first deployment simply saves an empty database.
compose run --rm --no-deps backup /bin/sh /backup.sh
compose run --rm migrate
compose up -d --remove-orphans
# Later manual commands can pass --env-file .env --env-file .release.
echo "TAG=$TAG" > .release
echo "deployed $TAG; roll back the images with: $0 <previous-tag>"
