#!/usr/bin/env bash
# Movie Bash — one-command install for a fresh Ubuntu VPS (Hostinger KVM).
#   sudo bash deploy/install.sh
# Asks for domain, database name/user/password and admin login (or generates secure values),
# writes .env, opens the firewall, starts website + PostgreSQL + HTTPS, and schedules daily backups.
set -euo pipefail
cd "$(dirname "$0")/.."

say() { printf '\n\033[1;34m> %s\033[0m\n' "$1"; }
ask() { local p="$1" d="${2:-}" v; read -r -p "$p${d:+ [$d]}: " v; echo "${v:-$d}"; }
secret() { openssl rand -base64 "$1" | tr -d '/+=\n' | cut -c1-"$2"; }

[ "$(id -u)" -eq 0 ] || { echo "Please run with sudo: sudo bash deploy/install.sh"; exit 1; }

say "Checking Docker"
if ! command -v docker >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com | sh
fi
docker compose version >/dev/null

if [ -f .env ]; then
  say ".env already exists - keeping your settings"
else
  say "A few questions (press Enter to accept the suggestion)"
  DOMAIN=$(ask "Your domain (without https://)" "moviebash.in")
  DB_NAME=$(ask "Database name" "moviebash")
  DB_USER=$(ask "Database user" "moviebash")
  DB_PASS=$(ask "Database password (Enter = generate a strong one)" "$(secret 32 28)")
  ADMIN_USER=$(ask "Admin username" "admin")
  ADMIN_PASS=$(ask "Admin password (min 10 chars, Enter = generate)" "$(secret 24 16)")
  WA_TOKEN=$(ask "WhatsApp Cloud API token (optional, Enter to skip)" "")
  WA_PHONE=$(ask "WhatsApp phone-number ID (optional)" "")
  WA_ADMIN=$(ask "Admin WhatsApp number for payment alerts (10 digits)" "9902923656")
  WA_VERIFY=$(ask "WhatsApp webhook verify token (Enter = generate)" "$(secret 24 16)")
  WA_SECRET=$(ask "Meta App secret (optional, Enter to skip)" "")
  WA_REPORT=$(ask "WhatsApp number for the 3 AM revenue and 10 PM tomorrow reports (10 digits, Enter to skip)" "")

  {
    echo "DOMAIN=${DOMAIN}"
    echo "NEXT_PUBLIC_APP_URL=https://${DOMAIN}"
    echo "JWT_SECRET=$(secret 64 64)"
    echo "POSTGRES_DB=${DB_NAME}"
    echo "POSTGRES_USER=${DB_USER}"
    echo "POSTGRES_PASSWORD=${DB_PASS}"
    echo "ADMIN_USERNAME=${ADMIN_USER}"
    echo "ADMIN_PASSWORD=${ADMIN_PASS}"
    echo "WHATSAPP_TOKEN=${WA_TOKEN}"
    echo "WHATSAPP_PHONE_NUMBER_ID=${WA_PHONE}"
    echo "WHATSAPP_ADMIN_NUMBER=91${WA_ADMIN: -10}"
    echo "WHATSAPP_API_VERSION=v21.0"
    echo "WHATSAPP_TEMPLATE_LANG=en"
    echo "WHATSAPP_TEMPLATE_CONFIRMATION=booking_confirmation_utility"
    echo "WHATSAPP_TEMPLATE_RECEIVED=booking_received_utility"
    echo "WHATSAPP_TEMPLATE_RESCHEDULE=booking_reschedule_utility"
    echo "WHATSAPP_TEMPLATE_CANCELLATION=booking_cancellation_utility"
    echo "WHATSAPP_TEMPLATE_REMINDER=booking_reminder_utility"
    echo "WHATSAPP_TEMPLATE_COMPLETED=booking_completed"
    echo "WHATSAPP_TEMPLATE_ADMIN_ALERT=admin_payment_alert_utility"
    echo "WHATSAPP_TEMPLATE_ENQUIRY_ALERT=enquiry_alert_utility"
    echo "WHATSAPP_VERIFY_TOKEN=${WA_VERIFY}"
    echo "WHATSAPP_APP_SECRET=${WA_SECRET}"
    echo "NEXT_PUBLIC_BUSINESS_PHONE=+91${WA_ADMIN: -10}"
    echo "# Automatic 8:30 PM reminders for tomorrow's bookings (delete this line to turn them off)"
    echo "CRON_SECRET=$(secret 48 40)"
    echo "# 3:00 AM revenue report and 10:00 PM tomorrow's bookings go to this number (empty = off)"
    echo "WHATSAPP_REPORT_NUMBER=${WA_REPORT:+91${WA_REPORT: -10}}"
    echo "# After Meta approves templates 9 and 10 (docs/WHATSAPP_TEMPLATES.md), remove the # from these two lines:"
    echo "# WHATSAPP_TEMPLATE_DAILY_REPORT=daily_revenue_report"
    echo "# WHATSAPP_TEMPLATE_TOMORROW_LIST=tomorrow_bookings_list"
  } > .env
  chmod 600 .env
  echo "Saved .env (readable by root only)."
fi

say "Firewall: allowing only SSH, HTTP and HTTPS"
if command -v ufw >/dev/null 2>&1; then
  ufw allow 22/tcp >/dev/null
  ufw allow 80/tcp >/dev/null
  ufw allow 443/tcp >/dev/null
  ufw --force enable >/dev/null || true
fi

say "Building and starting (first time takes 3-5 minutes)"
mkdir -p backups
chown -R 1001:1001 backups   # the app container runs as user 1001 and writes the nightly backups here
docker compose up -d --build
docker image prune -f >/dev/null 2>&1 || true

say "Setting the server clock to India time"
timedatectl set-timezone Asia/Kolkata 2>/dev/null || ln -sf /usr/share/zoneinfo/Asia/Kolkata /etc/localtime
systemctl restart cron 2>/dev/null || true   # cron reads the timezone only at start

say "Scheduling a nightly database backup at 12:00 midnight (keeps the latest 7)"
CRON="0 0 * * * cd $(pwd) && docker compose exec -T app node scripts/db-backup.js >> backups/backup.log 2>&1"
CURRENT=$( (crontab -l 2>/dev/null || true) | grep -v 'scripts/db-backup.js' || true)   # a new server has no crontab yet
printf '%s\n%s\n' "$CURRENT" "$CRON" | sed '/^$/d' | crontab -

say "Scheduling the automatic reminder at 8:30 PM (tomorrow's bookings)"
bash deploy/reminder-cron.sh

say "Waiting for the site to become healthy"
for _ in $(seq 1 60); do
  if docker compose exec -T app wget -qO- http://127.0.0.1:3000/api/health >/dev/null 2>&1; then break; fi
  sleep 3
done

# shellcheck disable=SC1091
source .env
printf '\n\033[1;32mMovie Bash is running\033[0m\n'
echo "  Website : https://${DOMAIN}"
echo "  Admin   : https://${DOMAIN}/admin/login"
echo "  Login   : ${ADMIN_USERNAME} / ${ADMIN_PASSWORD}"
echo "            (change it later in Admin -> Staff; restarts keep it. Forgot it? add ADMIN_PASSWORD_RESET=1 to .env, run bash deploy/update.sh, then remove that line)"
echo "  Webhook : https://${DOMAIN}/api/whatsapp/webhook   verify token: ${WHATSAPP_VERIFY_TOKEN:-not set}"
echo "  Logs    : docker compose logs -f app"
