# Deploying Movie Bash on Hostinger

> Short step-by-step version: [HOSTINGER_DEPLOY.md](../HOSTINGER_DEPLOY.md)

You need a **Hostinger VPS** (KVM 1 or higher). Shared, "Web" and "Cloud" hosting only offer MySQL and
can't run this site, because it needs Node.js and PostgreSQL.

The installer does everything in **one command**: the website, the PostgreSQL database, free HTTPS,
firewall, and a daily backup. When the site starts it creates the database, the tables and the indexes,
and the first admin account if there is none.

---

## 1. Create the VPS

1. hPanel → **VPS** → OS: **Ubuntu 24.04 with Docker**.
2. Note the VPS **IP address**. Set a strong root password, or add your SSH key.

## 2. Point your domain at it

hPanel → **Domains** → your domain → **DNS / Nameservers** → **DNS records**.

1. **Delete** every existing record named `@` or `www` of type **A**, **AAAA** or **CNAME**.
   New Hostinger domains come with a parking-page A record and an **AAAA (IPv6)** record. If either stays,
   the free HTTPS certificate fails and visitors may land on the parking page.
2. **Add** these two records:

| Type | Name | Value | TTL |
| --- | --- | --- | --- |
| A | `@` | VPS IP | 300 |
| A | `www` | VPS IP | 300 |

3. Leave MX/TXT records (email) as they are.

DNS usually updates within 5–30 minutes (up to a few hours). Check it at https://dnschecker.org: both
`yourdomain` and `www.yourdomain` must show the VPS IP **before** you run the installer.
`www.yourdomain` automatically redirects to `yourdomain`, so there is one address for search engines and ticket links.

## 3. Install, one command

Open hPanel → VPS → **Browser terminal** (or `ssh root@YOUR_IP`) and run:

```bash
git clone https://github.com/vj-mazu/mb_private_theatre.git /opt/moviebash && cd /opt/moviebash && sudo bash deploy/install.sh
```

If the repository is private, Git asks for a username and a password. Use a GitHub personal access token as the password.

The installer asks for:

| Question | Example | Note |
| --- | --- | --- |
| Domain | `moviebash.in` | without `https://` |
| Database name | `moviebash` | any name, letters/numbers/underscore |
| Database user | `moviebash` | |
| Database password | press Enter | generates a strong one; if you type your own, avoid `@ : / ?` |
| Admin username / password | `admin` / press Enter | printed at the end; change it after logging in |
| WhatsApp token / phone-number ID | optional | can be added to `.env` later |

When it finishes, it prints your website and admin URLs and the admin login.
Check it at `https://your-domain/api/health`, which should return `{"ok":true,"db":"up","tables":"ok"}`.

On a new, empty database the site fills itself with the starter content from `db/seed.json.gz`
(branches, theatres, slots, packages and prices, cakes, add-ons, photos, settings) and **no bookings**.
It only does this once; after that your admin changes are never overwritten.

**If HTTPS doesn't work:** the DNS records aren't pointing at the VPS yet. Fix them, wait, then run
`docker compose restart caddy`. `docker compose logs caddy` shows the certificate status.

## 4. Move your existing data

On your current PC: **Admin → Settings & backup → Backup with images** downloads a `.json` file.
Upload it to the server (hPanel File Manager → `/opt/moviebash/backups/`), then run:

```bash
cd /opt/moviebash
docker compose exec app node scripts/db-restore.js backups/YOUR-FILE.json --yes
```

This **replaces** all data on the server with the backup. A backup made without images keeps the images already on the server.

---

## Everyday commands (run in `/opt/moviebash`)

| Task | Command |
| --- | --- |
| Update to the newest code | `bash deploy/update.sh` (backup, pull, rebuild, health check) |
| View logs | `docker compose logs -f app` |
| Restart | `docker compose restart app` |
| Backup now | `docker compose exec app node scripts/db-backup.js` |
| Restore a backup | `docker compose exec app node scripts/db-restore.js backups/FILE --yes` |
| Change settings (WhatsApp keys etc.) | `nano .env` then `docker compose up -d` |

**Backups:** the installer sets the server clock to India time and schedules a backup every night at **12:00 midnight**
into `/opt/moviebash/backups`. It keeps the latest **7** (one week): on the 8th night the new backup is saved first, and only
then is the oldest one deleted. If a backup fails, nothing is deleted.
Each file is a full copy of every booking, setting and uploaded image, so the newest one alone restores the whole site.
Download a copy to your PC now and then. You can also download a backup any time from **Admin → Settings & backup**.

## Get an alert if the site goes down (free, 5 minutes)

The site has a health check at `https://YOUR-DOMAIN/api/health`. It answers OK only when both the website and the database work.

1. Create a free account at [uptimerobot.com](https://uptimerobot.com).
2. **Add New Monitor** → type **HTTP(s)** → URL `https://YOUR-DOMAIN/api/health` → check every **5 minutes**.
3. Under alert contacts, choose your email (and install the UptimeRobot mobile app for phone alerts).

If the website or database stops, you get an alert within about 5 minutes, and another one when it is back.

## Automatic tests

Run `npm test` before putting new code live. It checks prices, coupons, slots and extra hours, double booking,
expired payment holds, cancellations and revenue. The booking tests use a separate `<database>_test` database
(created automatically), so real bookings are never touched.

## Environment variables (`.env`)

| Variable | Required | Purpose |
| --- | --- | --- |
| `DOMAIN`, `NEXT_PUBLIC_APP_URL` | yes | Your domain and site URL (used for HTTPS, ticket links, SEO) |
| `JWT_SECRET` | yes | Signs admin logins: a long random string |
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | yes | Database name and credentials |
| `ADMIN_USERNAME`, `ADMIN_PASSWORD` | yes | The main admin login (password 10+ characters), created on the first start. Later starts keep the password changed in Admin → Staff |
| `ADMIN_PASSWORD_RESET` | no | `1` for one start puts the admin password back to `ADMIN_PASSWORD` (if it was forgotten). Remove it afterwards |
| `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` | optional | Meta WhatsApp Cloud API: automatic messages |
| `WHATSAPP_TEMPLATE_*` | optional | Approved template names, for messages outside the 24-hour chat window |
| `WHATSAPP_ADMIN_NUMBER` | recommended | Fallback team WhatsApp (e.g. `919902923656`). Team alerts (payment screenshot uploaded, enquiry, copy of confirmation and final bill) go to the **branch's phone** from Admin → Catalog → Branches; this number is used only when a branch has no phone |
| `WHATSAPP_TEMPLATE_ADMIN_ALERT` | recommended | Approved template for that alert, so it arrives even if the admin number has not messaged the business number in the last 24 hours (see below) |
| `WHATSAPP_REPORT_NUMBER` | optional | Gets the **10 PM list of tomorrow's bookings** (branch by branch, with branch totals) and the **3 AM revenue report** of the day before. Needs `CRON_SECRET`. Keep it in `.env`, then run `bash deploy/update.sh` (it adds the crontab lines) |
| `WHATSAPP_TEMPLATE_DAILY_REPORT`, `WHATSAPP_TEMPLATE_TOMORROW_LIST` | optional | Approved template names for those two reports (templates 9 and 10 in `docs/WHATSAPP_TEMPLATES.md`) |

### Admin payment alert template

WhatsApp only delivers a normal message to a number that wrote to your business number in the last 24 hours. For the admin alert
to arrive every time, create a template in Meta (WhatsApp Manager → Message templates → Create, category **Utility**,
name e.g. `admin_payment_alert`, language English) with this body, then set `WHATSAPP_TEMPLATE_ADMIN_ALERT=admin_payment_alert`:

```
Payment to verify: {{1}}
Special person: {{2}}
WhatsApp: {{3}}
Occasion: {{4}}
When: {{5}}
Room: {{6}}
Total: {{7}}
Open to check and confirm: {{8}}
```

Until it is approved, the alert still arrives whenever the admin number has messaged the business number in the last 24 hours.

## Security (what is already in place)

- Visitor request limits trust the `X-Real-IP` header, so keep the app behind Caddy (which sets it) or Vercel.

- HTTPS with an auto-renewing certificate and HSTS. The firewall only allows ports 22, 80 and 443.
- PostgreSQL is not exposed to the internet; only the app container can reach it.
- Admin sessions use signed, http-only, secure cookies that expire after 12 hours. Staff only see their branch, and no revenue.
- Login, booking, coupon, enquiry and upload endpoints are rate-limited.
- Prices, coupons, cake weight and discounts are always recalculated on the server.
- Uploads are re-encoded server-side (max 1600 px WebP) and stored in the database, so they're included in backups.
- Strict Content-Security-Policy, X-Frame-Options and nosniff headers, and no framework version header.
- `.env` is readable by root only and never committed to Git.

**Your checklist:** change the admin password after the first login, give each staff member their own account (Admin → Staff), and keep a backup copy off the server.

Known advisories (all need major upgrades, planned separately):
- Next.js 14: the remaining advisories are denial-of-service issues fixed only in Next 15+. The site doesn't use server actions or remote image sources (only its own photos are resized).
- Zod 3: oversized-collection memory issue. Booking inputs cap every list, so this is mitigated.
- exceljs: uses an old `uuid` package. It's only used inside the admin Excel export.

---

## Running on a Windows PC (testing)

1. Install Node.js 20+ and PostgreSQL.
2. Copy `.env.example` to `.env.local`, then set `DATABASE_URL` (for example `postgresql://postgres:PASSWORD@localhost:5432/moviebash`) and `JWT_SECRET`.
3. Double-click **`start-local.bat`**. It installs packages, creates the database and tables, and opens the site at http://localhost:3105.

## Test deployment: Vercel (site + API) + Supabase (database)

The website and its API are one Next.js app, so Vercel hosts both. No separate backend (Render) is needed.

1. **Supabase**: create a project in region **Mumbai (ap-south-1)**. In *Connect*, copy two URLs:
   - *Session pooler* (port 5432): used once from your PC for setup.
   - *Transaction pooler* (port 6543): used by Vercel.
2. **Create tables + admin** (from this folder, PowerShell):
   ```powershell
   $env:DATABASE_URL="<session pooler URL>"; $env:DATABASE_SSL="true"; $env:ADMIN_USERNAME="admin"; $env:ADMIN_PASSWORD="<strong password>"
   npm run db:setup
   ```
   To copy your local data instead: `npm run db:backup` (with your local `.env.local`), then with the Supabase variables above:
   `node scripts/db-restore.js backups\<newest>.json.gz --yes`
3. **Vercel**: import the GitHub repo. In *Settings → Environment Variables* add:

   | Name | Value |
   |---|---|
   | `DATABASE_URL` | Supabase **transaction pooler** URL (port 6543) |
   | `DATABASE_SSL` | `true` |
   | `JWT_SECRET` | long random string (`openssl rand -base64 48`) |
   | `NEXT_PUBLIC_APP_URL` | `https://<your-project>.vercel.app` |
   | `NEXT_PUBLIC_BUSINESS_PHONE` | `+91…` |
   | `WHATSAPP_*` | optional, same as `.env.example` |

   Then *Deployments → Redeploy* (`NEXT_PUBLIC_*` values are read at build time).

Notes: the app runs in Mumbai (`vercel.json`). After changing `db/schema.sql`, run `npm run db:setup` against Supabase again, because Vercel skips the automatic table check.
