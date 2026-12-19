#!/usr/bin/env bash
# Movie Bash: one-command update for the no-Docker install (deploy/lightsail-install.sh).
#   cd /opt/moviebash && sudo bash deploy/update.sh      (update.sh sends you here by itself)
# Saves a backup, downloads the newest code, rebuilds, restarts and checks the site.
# Also use it after editing .env: it applies the new values.
set -euo pipefail
cd "$(dirname "$0")/.."
APP_DIR=$(pwd)
APP_USER=moviebash

say() { printf '\n\033[1;34m> %s\033[0m\n' "$1"; }

[ "$(id -u)" -eq 0 ] || { echo "Please run with sudo: sudo bash deploy/update.sh"; exit 1; }
[ -f .env ] || { echo "No .env here. Run the installer first: sudo bash deploy/lightsail-install.sh"; exit 1; }

say "Saving a backup before the update"
runuser -u "$APP_USER" -- node scripts/db-backup.js >> backups/backup.log 2>&1 \
  && echo "Backup saved in backups/" || echo "Backup failed (see backups/backup.log). Continuing."

say "Downloading the newest code"
git config --global --get-all safe.directory 2>/dev/null | grep -qx "$APP_DIR" || git config --global --add safe.directory "$APP_DIR"
git checkout -- tsconfig.json 2>/dev/null || true   # the build may touch it; never let that block the pull
git pull --ff-only origin main
chown -R "$APP_USER:$APP_USER" "$APP_DIR"
chmod 600 .env

say "Building (3-8 minutes; the site stays on while it builds)"
# Build into a separate folder so the running site keeps working, then swap it in.
LOCK_HASH=$(sha256sum package-lock.json | cut -d' ' -f1)
if [ "$(cat node_modules/.moviebash-lock 2>/dev/null)" != "$LOCK_HASH" ]; then
  runuser -u "$APP_USER" -- env HOME="$APP_DIR" npm ci --no-audit --no-fund
  echo "$LOCK_HASH" > node_modules/.moviebash-lock
else
  echo "Packages unchanged."
fi
rm -rf .next-build
runuser -u "$APP_USER" -- env HOME="$APP_DIR" NEXT_DIST_DIR=.next-build NODE_OPTIONS=--max-old-space-size=1536 NEXT_TELEMETRY_DISABLED=1 npm run build

say "Restarting"
systemctl stop moviebash
rm -rf .next && mv .next-build .next
systemctl start moviebash

bash deploy/reminder-cron.sh

say "Checking the site"
for _ in $(seq 1 60); do
  if curl -fsS http://127.0.0.1:3000/api/health 2>/dev/null | grep -q '"ok":true'; then
    printf '\n\033[1;32mUpdate done. The site is working.\033[0m\n'
    exit 0
  fi
  sleep 3
done
printf '\n\033[1;31mThe site did not become healthy. Showing the last log lines:\033[0m\n'
journalctl -u moviebash -n 60 --no-pager
exit 1
