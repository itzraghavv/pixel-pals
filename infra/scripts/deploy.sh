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
# Compose does not notice edits inside mounted files, such as the Caddyfile.
compose up -d --no-deps --force-recreate caddy backup

ready() { compose exec -T caddy wget -q -T 3 -O /dev/null "http://$1/readyz" 2>/dev/null; }
realtime=$(compose config --services | sed -n 's/^realtime-.*/&:8081/p')
for node in api:8080 $realtime; do
	tries=0
	until ready "$node"; do
		tries=$((tries + 1))
		if [ "$tries" -ge 30 ]; then
			compose logs --tail 40 "${node%:*}" >&2
			echo "$node is not ready; $TAG was not recorded as deployed" >&2
			exit 1
		fi
		sleep 2
	done
done
# Later manual commands can pass --env-file .env --env-file .release.
echo "TAG=$TAG" > .release
echo "deployed $TAG; roll back the images with: $0 <previous-tag>"
