#!/usr/bin/env bash
# Adds (or removes) the daily 8:30 PM job that sends WhatsApp reminders for tomorrow's confirmed bookings.
# On when CRON_SECRET is set in .env. The server clock is India time (deploy/install.sh sets it).
set -euo pipefail
cd "$(dirname "$0")/.."
SECRET=$(grep -E '^CRON_SECRET=' .env 2>/dev/null | head -1 | cut -d= -f2- || true)
if [ -f /etc/systemd/system/moviebash.service ]; then
  # No-Docker install (deploy/lightsail-install.sh): the site listens on 127.0.0.1:3000.
  LINE="30 20 * * * cd $(pwd) && curl -fsS -H \"Authorization: Bearer \$(grep -E '^CRON_SECRET=' .env | cut -d= -f2-)\" http://127.0.0.1:3000/api/cron/reminders >> backups/reminders.log 2>&1"
else
  LINE="30 20 * * * cd $(pwd) && docker compose exec -T app wget -qO- --header=\"Authorization: Bearer \$(grep -E '^CRON_SECRET=' .env | cut -d= -f2-)\" http://127.0.0.1:3000/api/cron/reminders >> backups/reminders.log 2>&1"
fi
CURRENT=$( (crontab -l 2>/dev/null || true) | grep -v 'api/cron/reminders' || true)
if [ -n "$SECRET" ]; then
  printf '%s\n%s\n' "$CURRENT" "$LINE" | sed '/^$/d' | crontab -
  echo "Automatic reminders: on (every day at 8:30 PM)"
else
  printf '%s\n' "$CURRENT" | sed '/^$/d' | crontab -
  echo "Automatic reminders: off (no CRON_SECRET in .env)"
fi
