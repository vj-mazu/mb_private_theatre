#!/usr/bin/env bash
# Movie Bash: one-command update on the Hostinger VPS.
#   cd /opt/moviebash && bash deploy/update.sh
# Saves a backup first, downloads the newest code from GitHub, rebuilds, restarts and checks the site.
# Also use it after editing .env (new passwords, WhatsApp keys): it applies the new values.
set -euo pipefail
cd "$(dirname "$0")/.."

# Installed without Docker (AWS Lightsail, deploy/lightsail-install.sh)? Use that update instead.
if [ -f /etc/systemd/system/moviebash.service ]; then exec bash deploy/lightsail-update.sh "$@"; fi

say() { printf '\n\033[1;34m> %s\033[0m\n' "$1"; }

[ -f .env ] || { echo "No .env here. Run the installer first: sudo bash deploy/install.sh"; exit 1; }

if docker compose ps --status running app 2>/dev/null | grep -q app; then
  say "Saving a backup before the update"
  docker compose exec -T app node scripts/db-backup.js >> backups/backup.log 2>&1 \
    && echo "Backup saved in backups/" || echo "Backup failed (see backups/backup.log). Continuing."
fi

say "Downloading the newest code"
git pull --ff-only origin main

say "Building and restarting (2-5 minutes; the site stays on while it builds, then restarts in a few seconds)"
docker compose up -d --build
docker image prune -f >/dev/null 2>&1 || true

bash deploy/reminder-cron.sh

say "Checking the site"
for _ in $(seq 1 60); do
  if docker compose exec -T app wget -qO- http://127.0.0.1:3000/api/health 2>/dev/null | grep -q '"ok":true'; then
    printf '\n\033[1;32mUpdate done. The site is working.\033[0m\n'
    exit 0
  fi
  sleep 3
done
printf '\n\033[1;31mThe site did not become healthy. Showing the last log lines:\033[0m\n'
docker compose logs --tail 60 app
exit 1
