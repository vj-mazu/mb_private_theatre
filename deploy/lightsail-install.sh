#!/usr/bin/env bash
# Movie Bash — one-command install WITHOUT Docker, for a small server (AWS Lightsail $7: 1 GB RAM, 40 GB disk).
#   sudo bash deploy/lightsail-install.sh
# Installs Node.js 22, PostgreSQL, Caddy (automatic HTTPS) and ffmpeg directly on Ubuntu (22.04 or 24.04),
# asks a few questions, writes .env, builds the site, runs it as a service that starts by itself after a reboot,
# and schedules the nightly backup (12:00 midnight) and the WhatsApp reminders (8:30 PM).
# Safe to run again: it keeps an existing .env and database.
set -euo pipefail
cd "$(dirname "$0")/.."
APP_DIR=$(pwd)
APP_USER=moviebash
export DEBIAN_FRONTEND=noninteractive

say() { printf '\n\033[1;34m> %s\033[0m\n' "$1"; }
ask() { local p="$1" d="${2:-}" v; read -r -p "$p${d:+ [$d]}: " v; echo "${v:-$d}"; }
secret() { openssl rand -base64 "$1" | tr -d '/+=\n' | cut -c1-"$2"; }

[ "$(id -u)" -eq 0 ] || { echo "Please run with sudo: sudo bash deploy/lightsail-install.sh"; exit 1; }

say "Adding 2 GB swap (extra memory so the build works on 1 GB RAM)"
if [ "$(swapon --show --noheadings | wc -l)" -eq 0 ]; then
  fallocate -l 2G /swapfile || dd if=/dev/zero of=/swapfile bs=1M count=2048
  chmod 600 /swapfile
  mkswap /swapfile >/dev/null
  swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  sysctl -q vm.swappiness=10
  echo 'vm.swappiness=10' > /etc/sysctl.d/99-moviebash-swap.conf
else
  echo "Swap already on."
fi

say "Setting the server clock to India time"
timedatectl set-timezone Asia/Kolkata 2>/dev/null || ln -sf /usr/share/zoneinfo/Asia/Kolkata /etc/localtime

say "Installing system packages (PostgreSQL, ffmpeg, tools)"
apt-get update -q
apt-get install -y -q curl ca-certificates gnupg git openssl cron ufw ffmpeg postgresql postgresql-contrib \
  debian-keyring debian-archive-keyring apt-transport-https

say "Installing Node.js 22"
if ! command -v node >/dev/null 2>&1 || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y -q nodejs
fi
node -v

say "Installing Caddy (automatic HTTPS)"
if ! command -v caddy >/dev/null 2>&1; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -q
  apt-get install -y -q caddy
fi

systemctl enable --now postgresql cron >/dev/null
systemctl restart cron   # cron reads the timezone only at start

if [ -f .env ]; then
  say ".env already exists - keeping your settings"
else
  say "A few questions (press Enter to accept the suggestion)"
  DOMAIN=""
  while ! printf '%s' "$DOMAIN" | grep -qE '^[a-z0-9-]+(\.[a-z0-9-]+)+$'; do
    DOMAIN=$(ask "Your domain, like moviebash.in (no https://, no www)" "")
    # Accept https://www.Example.com/ too: keep only example.com
    DOMAIN=$(printf '%s' "$DOMAIN" | tr 'A-Z' 'a-z' | sed -E 's#^[a-z]+://##; s#^www\.##; s#/.*$##; s#[[:space:]]##g')
    printf '%s' "$DOMAIN" | grep -qE '^[a-z0-9-]+(\.[a-z0-9-]+)+$' || echo "That is not a domain. Type it like: moviebash.in"
  done
  DB_NAME=$(ask "Database name" "moviebash")
  DB_USER=$(ask "Database user" "moviebash")
  DB_PASS=$(ask "Database password (Enter = generate a strong one)" "$(secret 32 28)")
  ADMIN_USER=$(ask "Admin username" "admin")
  ADMIN_PASS=$(ask "Admin password (min 10 chars, Enter = generate)" "$(secret 24 16)")
  while [ "${#ADMIN_PASS}" -lt 10 ]; do
    echo "Too short (${#ADMIN_PASS} characters). The admin password needs 10 or more."
    ADMIN_PASS=$(ask "Admin password (min 10 chars, Enter = generate)" "$(secret 24 16)")
  done
  WA_TOKEN=$(ask "WhatsApp Cloud API token (optional, Enter to skip)" "")
  WA_PHONE=$(ask "WhatsApp phone-number ID (optional)" "")
  WA_ADMIN=$(ask "Main admin WhatsApp number (10 digits; used only if a branch has no phone)" "9902923656")
  WA_VERIFY=$(ask "WhatsApp webhook verify token (Enter = generate)" "$(secret 24 16)")
  WA_SECRET=$(ask "Meta App secret (optional, Enter to skip)" "")
  WA_REPORT=$(ask "WhatsApp number for the 3 AM revenue and 10 PM tomorrow reports (10 digits, Enter to skip)" "")
  DB_PASS_URL=$(node -e 'process.stdout.write(encodeURIComponent(process.argv[1]))' "$DB_PASS")

  {
    echo "DOMAIN=${DOMAIN}"
    echo "NEXT_PUBLIC_APP_URL=https://${DOMAIN}"
    echo "JWT_SECRET=$(secret 64 64)"
    echo "POSTGRES_DB=${DB_NAME}"
    echo "POSTGRES_USER=${DB_USER}"
    echo "POSTGRES_PASSWORD=${DB_PASS}"
    echo "DATABASE_URL=postgresql://${DB_USER}:${DB_PASS_URL}@127.0.0.1:5432/${DB_NAME}"
    echo "DATABASE_SSL=false"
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
  echo "Saved .env"
fi

# Read the values back from .env (works for a new or an existing one).
envval() { grep -E "^$1=" .env | head -1 | cut -d= -f2- | sed 's/^"//; s/"$//'; }
DOMAIN=$(envval DOMAIN)
DB_NAME=$(envval POSTGRES_DB); DB_USER=$(envval POSTGRES_USER); DB_PASS=$(envval POSTGRES_PASSWORD)
[ -n "$DOMAIN" ] && [ -n "$DB_NAME" ] && [ -n "$DB_USER" ] && [ -n "$DB_PASS" ] || { echo ".env needs DOMAIN, POSTGRES_DB, POSTGRES_USER and POSTGRES_PASSWORD"; exit 1; }
if ! grep -qE '^DATABASE_URL=' .env; then
  { echo "DATABASE_URL=postgresql://${DB_USER}:$(node -e 'process.stdout.write(encodeURIComponent(process.argv[1]))' "$DB_PASS")@127.0.0.1:5432/${DB_NAME}"
    echo "DATABASE_SSL=false"; } >> .env
fi

say "Creating the database (PostgreSQL on this server, not open to the internet)"
SQL_PASS=${DB_PASS//\'/\'\'}
sudo -u postgres psql -q -v ON_ERROR_STOP=1 <<SQL
DO \$\$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '${DB_USER}') THEN CREATE ROLE "${DB_USER}" LOGIN; END IF;
END \$\$;
ALTER ROLE "${DB_USER}" WITH LOGIN PASSWORD '${SQL_PASS}';
SQL
if ! sudo -u postgres psql -tAc "SELECT 1 FROM pg_database WHERE datname='${DB_NAME}'" | grep -q 1; then
  sudo -u postgres createdb -O "$DB_USER" "$DB_NAME"
fi

say "Creating the '${APP_USER}' user that runs the website"
id "$APP_USER" >/dev/null 2>&1 || useradd --system --home-dir "$APP_DIR" --shell /usr/sbin/nologin "$APP_USER"
mkdir -p backups
chown -R "$APP_USER:$APP_USER" "$APP_DIR"
chmod 600 .env
git config --global --get-all safe.directory 2>/dev/null | grep -qx "$APP_DIR" || git config --global --add safe.directory "$APP_DIR"

say "Installing and building the website (first time 5-10 minutes on the small server)"
runuser -u "$APP_USER" -- env HOME="$APP_DIR" npm ci --no-audit --no-fund
sha256sum package-lock.json | cut -d' ' -f1 > node_modules/.moviebash-lock
# Tables + admin login first: a wrong database password stops here in seconds, not after the long build.
runuser -u "$APP_USER" -- env HOME="$APP_DIR" node scripts/db-setup.js
runuser -u "$APP_USER" -- env HOME="$APP_DIR" NODE_OPTIONS=--max-old-space-size=1536 NEXT_TELEMETRY_DISABLED=1 npm run build

say "Setting up the website service (starts by itself after a reboot)"
NODE=$(command -v node)
cat > /etc/systemd/system/moviebash.service <<UNIT
[Unit]
Description=Movie Bash website
After=network.target postgresql.service
Wants=postgresql.service

[Service]
Type=simple
User=${APP_USER}
WorkingDirectory=${APP_DIR}
Environment=NODE_ENV=production
Environment=NEXT_TELEMETRY_DISABLED=1
Environment=HOME=${APP_DIR}
Environment=NODE_OPTIONS=--max-old-space-size=512
# Tables / admin login first, then the site itself (node directly: npm would use ~60 MB more memory)
ExecStartPre=${NODE} scripts/db-setup.js
ExecStart=${NODE} node_modules/next/dist/bin/next start -p 3000 -H 127.0.0.1
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable moviebash >/dev/null
systemctl restart moviebash

say "Setting up HTTPS for ${DOMAIN} (and www.${DOMAIN} -> ${DOMAIN})"
cat > /etc/caddy/Caddyfile <<CADDY
# Movie Bash — written by deploy/lightsail-install.sh
${DOMAIN} {
	encode zstd gzip
	reverse_proxy 127.0.0.1:3000 {
		# The app limits requests per visitor by this header, so a value sent by the visitor must be replaced.
		header_up X-Real-IP {remote_host}
	}
}

www.${DOMAIN} {
	redir https://${DOMAIN}{uri} permanent
}
CADDY
systemctl enable caddy >/dev/null
systemctl restart caddy

say "Firewall: allowing only SSH, HTTP and HTTPS"
ufw allow 22/tcp >/dev/null
ufw allow 80/tcp >/dev/null
ufw allow 443/tcp >/dev/null
ufw --force enable >/dev/null || true

say "Scheduling a nightly database backup at 12:00 midnight (keeps the latest 7)"
CRON="0 0 * * * cd ${APP_DIR} && /usr/sbin/runuser -u ${APP_USER} -- /usr/bin/node scripts/db-backup.js >> backups/backup.log 2>&1"
CURRENT=$( (crontab -l 2>/dev/null || true) | grep -v 'scripts/db-backup.js' || true)   # a new server has no crontab yet
printf '%s\n%s\n' "$CURRENT" "$CRON" | sed '/^$/d' | crontab -

say "Scheduling the automatic reminder at 8:30 PM (tomorrow's bookings)"
bash deploy/reminder-cron.sh

say "Waiting for the site to become healthy"
OK=0
for _ in $(seq 1 60); do
  if curl -fsS http://127.0.0.1:3000/api/health 2>/dev/null | grep -q '"ok":true'; then OK=1; break; fi
  sleep 3
done
if [ "$OK" -ne 1 ]; then
  printf '\n\033[1;31mThe site did not start. Last log lines:\033[0m\n'
  journalctl -u moviebash -n 60 --no-pager
  exit 1
fi

printf '\n\033[1;32mMovie Bash is running\033[0m\n'
echo "  Website : https://${DOMAIN}   (HTTPS starts working once the domain's DNS points to this server)"
echo "  Admin   : https://${DOMAIN}/admin/login"
echo "  Login   : $(envval ADMIN_USERNAME) / $(envval ADMIN_PASSWORD)"
echo "            (change it later in Admin -> Staff; restarts keep it. Forgot it? add ADMIN_PASSWORD_RESET=1 to .env, run sudo bash deploy/update.sh, then remove that line)"
echo "  Webhook : https://${DOMAIN}/api/whatsapp/webhook   verify token: $(envval WHATSAPP_VERIFY_TOKEN)"
echo "  Logs    : journalctl -u moviebash -f"
