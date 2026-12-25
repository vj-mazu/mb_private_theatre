# Movie Bash: deploy on Hostinger (step by step)

Time needed: about 30 minutes, plus waiting for DNS.

**You need a Hostinger VPS** (KVM 1 or bigger, Ubuntu). Normal "Web / Shared / Cloud hosting" cannot run this site:
it needs Node.js and PostgreSQL.

One command installs everything: the website, the database, free HTTPS (SSL), the firewall and a nightly backup.
The build is automatic (Docker), so you never run `npm` on the server.

---

## Step 1: Before you start

- [ ] On your current live site (AWS), open **Admin → Settings & backup → Backup with images**. Save the `.json` file on your PC. It holds all your bookings, payments, prices and photos.
- [ ] Push the latest code to GitHub (`git push`).
- [ ] If the GitHub repo is **private**, make a token: GitHub → Settings → Developer settings → **Fine-grained tokens** →
      Generate → Repository access: only `mb_private_theatre` → Permissions: **Contents: Read-only**. Copy the token.

## Step 2: Create the VPS

1. hPanel → **VPS** → choose OS **Ubuntu 24.04** (the "with Docker" option is fine too).
2. Set a strong root password.
3. Copy the VPS **IP address**.

## Step 3: Point your domain to the VPS

hPanel → **Domains** → your domain → **DNS / Nameservers** → **DNS records**:

1. **Delete** old records named `@` or `www` of type **A**, **AAAA** and **CNAME** (Hostinger adds a parking page and an IPv6 record; they break SSL).
2. **Add**:

| Type | Name | Points to | TTL |
|---|---|---|---|
| A | `@` | VPS IP | 300 |
| A | `www` | VPS IP | 300 |

3. Do not touch MX / TXT records (email).
4. Wait until https://dnschecker.org shows the VPS IP for both `yourdomain.com` and `www.yourdomain.com` (5 to 30 minutes).

## Step 4: Install (one command)

hPanel → VPS → **Browser terminal** (or `ssh root@VPS_IP`). Paste **one** of these:

**Public repo:**
```bash
git clone https://github.com/vj-mazu/mb_private_theatre.git /opt/moviebash && cd /opt/moviebash && sudo bash deploy/install.sh
```

**Private repo** (put your token from step 1 in place of `TOKEN`):
```bash
git clone https://TOKEN@github.com/vj-mazu/mb_private_theatre.git /opt/moviebash && cd /opt/moviebash && sudo bash deploy/install.sh
```

It asks a few questions. Press **Enter** to accept the suggestion in `[ ]`:

| Question | What to type |
|---|---|
| Your domain | `yourdomain.com` (no `https://`, no `www`) |
| Database name / user | press Enter |
| Database password | press Enter (it makes a strong one) |
| Admin username | `admin` |
| Admin password | a new password, **10+ characters** (not the old one) |
| WhatsApp token | your Meta **permanent** access token |
| WhatsApp phone-number ID | `1422173967653830` |
| Admin WhatsApp number | `9902923656` |
| Webhook verify token | press Enter, or type `mbverify7Kq2xP9d` to keep the same one |
| Meta App secret | Meta app → Settings → Basic → App secret (or press Enter to skip) |
| Report number | the 10-digit WhatsApp number that gets the 3 AM revenue report and the 10 PM tomorrow list (Enter = off) |

The WhatsApp template names (`..._utility` and `booking_completed`) are filled in for you. For the two team reports, after Meta approves
templates 9 and 10 (`docs/WHATSAPP_TEMPLATES.md`), run `nano .env`, remove the `#` in front of `WHATSAPP_TEMPLATE_DAILY_REPORT` and
`WHATSAPP_TEMPLATE_TOMORROW_LIST`, then `bash deploy/update.sh`.

It takes 3 to 5 minutes. At the end it shows the website link, the admin login and the webhook link. **Take a photo or copy them.**

Check: open `https://yourdomain.com/api/health`. It must show `{"ok":true,"db":"up","tables":"ok"}`.

## Step 5: Move your data from the old site

1. hPanel → VPS → **File manager** (or WinSCP). Upload the backup `.json` from step 1 into `/opt/moviebash/backups/`.
2. In the terminal:
```bash
cd /opt/moviebash && docker compose exec app node scripts/db-restore.js backups/YOUR-FILE.json --yes && docker compose restart app
```
3. Open the site and the admin. Check bookings, prices and photos.

The restore brings back the old staff accounts and their passwords too, so log in with your **old** admin password.
(If you do not remember it, see "Admin password" below.)

## Step 6: Update Meta (WhatsApp)

1. Meta app → **WhatsApp → Configuration → Webhook → Edit**:
   - Callback URL: `https://yourdomain.com/api/whatsapp/webhook`
   - Verify token: the one the installer showed
   - **Verify and save**, then subscribe to **messages**.
2. Meta app → **Settings → Basic**: change the Privacy policy URL to `https://yourdomain.com/privacy-policy`
   and the Terms URL to `https://yourdomain.com/terms-and-conditions`. Save.

## Step 7: Switch off the old site

If the old site (AWS) stays on, you have **two sites with two different databases**, and bookings get split.

- Take the backup of step 1 **just before** you switch, so no booking made in between is lost.
- AWS Lightsail → your instance → **Stop** (keep it a few days as a spare, then delete it so it stops billing).
- If GitHub Actions was set up for AWS, change `VPS_HOST` / `VPS_USER` / `VPS_SSH_KEY` to the Hostinger VPS (step 8).

## Step 8 (optional): Automatic deploy on every GitHub push

Without this, you update with one command (see below). With it, every `git push` updates the site by itself.

1. In the VPS terminal, make a key (press Enter for every question):
```bash
ssh-keygen -t ed25519 -f ~/.ssh/github_deploy -N "" && cat ~/.ssh/github_deploy.pub >> ~/.ssh/authorized_keys && cat ~/.ssh/github_deploy
```
2. Copy everything it prints (from `-----BEGIN` to `END ... KEY-----`).
3. GitHub → repo → **Settings → Secrets and variables → Actions → New repository secret**. Add three:

| Name | Value |
|---|---|
| `VPS_HOST` | VPS IP |
| `VPS_USER` | `root` |
| `VPS_SSH_KEY` | the key you copied |

4. Done. GitHub → **Actions** tab shows each deploy (green = OK). Until these secrets exist, the action does nothing.

---

## Everyday commands (in the terminal)

Always start with `cd /opt/moviebash`.

| Task | Command |
|---|---|
| **Update the site to the newest code** | `bash deploy/update.sh` |
| Change a password / WhatsApp key | `nano .env` → edit → Ctrl+O, Enter, Ctrl+X → `bash deploy/update.sh` |
| See the logs | `docker compose logs -f app` (Ctrl+C to exit) |
| Restart | `docker compose restart app` |
| Backup now | `docker compose exec app node scripts/db-backup.js` |
| Restore a backup | `docker compose exec app node scripts/db-restore.js backups/FILE --yes && docker compose restart app` |
| Is it working? | `curl -s https://yourdomain.com/api/health` |

`update.sh` saves a backup first, downloads the new code, rebuilds, restarts and checks the site.

**Admin password:** `ADMIN_PASSWORD` in `.env` creates the admin login the first time. After that, change it in **Admin → Staff**: restarts and updates keep the new password. Forgot it? Add `ADMIN_PASSWORD_RESET=1` to `.env` (`nano .env`), run `bash deploy/update.sh` (the password goes back to `ADMIN_PASSWORD`), then remove that line.

**Backups:** made every night at 12 midnight in `/opt/moviebash/backups` (the last 7 are kept).
Download one to your PC each week.

## If something goes wrong

| Problem | Fix |
|---|---|
| No HTTPS / "not secure" | DNS is not pointing to the VPS yet. Fix DNS, wait, then `docker compose restart caddy`. Check `docker compose logs caddy`. |
| Hostinger parking page shows | An old A or AAAA record is still in DNS. Delete it. |
| Site down after update | `docker compose logs --tail 100 app` and send me the output. |
| WhatsApp not sending | Admin → WhatsApp log: read the error. Check the token and template names in `.env`, then `bash deploy/update.sh`. |
| `git pull` asks for a password | Private repo: `git remote set-url origin https://TOKEN@github.com/vj-mazu/mb_private_theatre.git` |

## Free uptime alert

https://uptimerobot.com → New monitor → HTTP(s) → `https://yourdomain.com/api/health` → every 5 minutes.
You get an email if the site goes down.

## Final checklist

- [ ] `/api/health` shows ok
- [ ] Home, Book, Gallery pages open on a phone
- [ ] Admin login works (after the restore: the old site's password)
- [ ] Old data restored (bookings, prices, photos)
- [ ] Test booking with a new number: "payment received" message arrives; Confirm → confirmation arrives; admin alert arrives
- [ ] Meta webhook saved with the new domain
- [ ] Old site (AWS) switched off
- [ ] UptimeRobot set
