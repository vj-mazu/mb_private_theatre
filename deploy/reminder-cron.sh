#!/usr/bin/env bash
# Adds (or removes) the daily jobs that call the site's scheduled endpoints. The server clock is India time (deploy/install.sh sets it).
#   8:30 PM  WhatsApp reminders for tomorrow's confirmed bookings          (needs CRON_SECRET in .env)
#   10:00 PM tomorrow's bookings, branch by branch, to the report number    (needs CRON_SECRET and WHATSAPP_REPORT_NUMBER)
#   3:00 AM  yesterday's revenue report to the report number                (needs CRON_SECRET and WHATSAPP_REPORT_NUMBER)
# Each job has its own crontab line, replaced (never duplicated) every time this runs.
set -euo pipefail
cd "$(dirname "$0")/.."
envval() { grep -E "^$1=" .env 2>/dev/null | head -1 | cut -d= -f2- | tr -d '"' | tr -d '\r' || true; }
SECRET=$(envval CRON_SECRET)
REPORT=$(envval WHATSAPP_REPORT_NUMBER)

call() { # $1 = endpoint path
  if [ -f /etc/systemd/system/moviebash.service ]; then
    # No-Docker install (deploy/lightsail-install.sh): the site listens on 127.0.0.1:3000.
    echo "cd $(pwd) && curl -fsS -H \"Authorization: Bearer \$(grep -E '^CRON_SECRET=' .env | cut -d= -f2-)\" http://127.0.0.1:3000$1 >> backups/reminders.log 2>&1"
  else
    echo "cd $(pwd) && docker compose exec -T app wget -qO- --header=\"Authorization: Bearer \$(grep -E '^CRON_SECRET=' .env | cut -d= -f2-)\" http://127.0.0.1:3000$1 >> backups/reminders.log 2>&1"
  fi
}

CURRENT=$( (crontab -l 2>/dev/null || true) | grep -v 'api/cron/reminders' | grep -v 'api/cron/tomorrow-list' | grep -v 'api/cron/daily-report' || true)
LINES=""
STATUS=""
if [ -n "$SECRET" ]; then
  LINES="30 20 * * * $(call /api/cron/reminders)"
  STATUS="Automatic reminders: on (every day at 8:30 PM)"
  if [ -n "$REPORT" ]; then
    LINES="$LINES
0 22 * * * $(call /api/cron/tomorrow-list)
0 3 * * * $(call /api/cron/daily-report)"
    STATUS="$STATUS
Tomorrow's bookings list: on (every day at 10:00 PM) -> $REPORT
Daily revenue report: on (every day at 3:00 AM) -> $REPORT"
  else
    STATUS="$STATUS
Team reports: off (no WHATSAPP_REPORT_NUMBER in .env)"
  fi
else
  STATUS="Automatic reminders and team reports: off (no CRON_SECRET in .env)"
fi
printf '%s\n%s\n' "$CURRENT" "$LINES" | sed '/^$/d' | crontab -
echo "$STATUS"
