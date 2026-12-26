#!/bin/sh
# Dump the database to /backups and keep seven days. "loop" repeats every 24 hours.
set -eu
backup() {
	file="/backups/pals-$(date -u +%Y%m%dT%H%M%SZ).dump"
	# Rename only after success, so a partial dump is never mistaken for a backup.
	# Left by a dump that was interrupted; recent ones may belong to a dump still running.
	find /backups -name 'pals-*.dump.partial' -mmin +60 -delete
	if ! pg_dump --format=custom --file="$file.partial" || ! mv "$file.partial" "$file"; then
		rm -f "$file.partial"
		return 1
	fi
	echo "saved $file"
	find /backups -name 'pals-*.dump' -mtime +6 -delete
}
if [ "${1:-}" != loop ]; then
	backup
	exit
fi
while :; do
	if backup; then sleep 86400; else echo "backup failed; retrying in 5 minutes" >&2; sleep 300; fi
done
