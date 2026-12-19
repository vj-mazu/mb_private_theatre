# Movie Bash: deploy on AWS Lightsail ($7 plan), step by step

Time needed: about 40 minutes, plus waiting for DNS.

The $7 plan has **1 GB RAM, 2 vCPU, 40 GB disk**. This guide installs **without Docker** (`deploy/lightsail-install.sh`):
Docker itself would use only about 3 GB of the 40 GB disk, but every MB of the 1 GB memory counts, so the site,
PostgreSQL and Caddy (HTTPS) run directly on Ubuntu. The script also adds 2 GB swap so the build does not run out of memory.

One command installs everything: Node.js 22, PostgreSQL, free HTTPS, ffmpeg (video uploads), the firewall,
the website service (starts by itself after a reboot), the nightly backup (12:00 midnight) and the WhatsApp reminders (8:30 PM).

---

## Step 1: Before you start

- [ ] Push the latest code to GitHub (`git push`).
- [ ] If the GitHub repo is **private**, make a token: GitHub → Settings → Developer settings → **Fine-grained tokens** →
      Generate → Repository access: only `mb_private_theatre` → Permissions: **Contents: Read-only**. Copy the token.
- [ ] Optional, only if you want to keep the bookings now on Vercel: live site → **Admin → Settings & backup → Backup with images**.
      Save the `.json` file on your PC.
- [ ] Keep ready (from Vercel → Settings → Environment Variables): `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_APP_SECRET`.

## Step 2: Create the server

AWS console → **Lightsail** → **Create instance**:

1. Region: **Mumbai (ap-south-1)** (closest to Bangalore).
2. Platform **Linux/Unix** → **OS only** → **Ubuntu 24.04 LTS**.
3. Plan: **$7 USD** (1 GB RAM, 2 vCPU, 40 GB SSD), dual-stack.
4. Name: `moviebash` → **Create instance**. Wait until it shows **Running**.

## Step 3: Fixed IP and firewall (Lightsail console)

1. **Networking** tab → **Create static IP** → attach it to `moviebash` → Create. Copy the IP.
   (Free while it is attached. Without it, the IP changes on every restart and the site breaks.)
2. Open the instance → **Networking** tab → **IPv4 Firewall** → **Add rule** → **HTTPS** (443) → Create.
   SSH (22) and HTTP (80) are already there. All three must be in the list.
3. If the IPv6 firewall is on, add HTTPS there too (or leave IPv6 off and do not add an AAAA DNS record).

## Step 4: Point your domain to the server

At your domain's DNS (for a Hostinger domain: hPanel → Domains → DNS records):

1. **Delete** old `@` and `www` records of type **A**, **AAAA** and **CNAME**.
2. **Add**:

| Type | Name | Points to | TTL |
|---|---|---|---|
| A | `@` | static IP | 300 |
| A | `www` | static IP | 300 |

3. Do not touch MX / TXT records (email).
4. Wait until https://dnschecker.org shows the static IP for `yourdomain.com` and `www.yourdomain.com`.

## Step 5: Install (one command)

Lightsail → instance → **Connect using SSH** (opens a terminal in the browser, user `ubuntu`). Paste **one** of these:

**Public repo:**
```bash
sudo git clone https://github.com/vj-mazu/mb_private_theatre.git /opt/moviebash && cd /opt/moviebash && sudo bash deploy/lightsail-install.sh
```

**Private repo** (your token from step 1 in place of `TOKEN`):
```bash
sudo git clone https://TOKEN@github.com/vj-mazu/mb_private_theatre.git /opt/moviebash && cd /opt/moviebash && sudo bash deploy/lightsail-install.sh
```

Questions (press **Enter** to accept the suggestion in `[ ]`):

| Question | What to type |
|---|---|
| Your domain | `yourdomain.com` (no `https://`, no `www`) |
| Database name / user / password | press Enter (3 times) |
| Admin username | `admin` |
| Admin password | a **new** password, 10+ characters |
| WhatsApp token | your Meta **permanent** token |
| WhatsApp phone-number ID | `1422173967653830` |
| Main admin WhatsApp number | `9902923656` |
| Webhook verify token | type `mbverify7Kq2xP9d` to keep the same one as now |
| Meta App secret | Meta app → Settings → Basic → App secret |

The 8 WhatsApp template names are filled in for you (`..._utility` and `booking_completed`).
The 8:30 PM reminder key (`CRON_SECRET`) is made for you.

It takes 10 to 15 minutes the first time. At the end it shows the website link, admin login and webhook link. **Copy them.**

Check: open `https://yourdomain.com/api/health`. It must show `{"ok":true,...}`.

## Step 6 (optional): Bring the old data from Vercel

Skip this for a fresh start.

1. In the browser SSH window: top-right **⚙ / ⋮ → Upload file** → choose the `.json` backup (it goes to `/home/ubuntu`).
2. Paste (put your file name in place of `FILE.json`):
```bash
sudo mv ~/FILE.json /opt/moviebash/backups/ && cd /opt/moviebash && sudo runuser -u moviebash -- node scripts/db-restore.js backups/FILE.json --yes && sudo systemctl restart moviebash
```
3. Open the site and admin. Check bookings, prices, photos and the branch phone numbers (Admin → Catalog → Branches).

## Step 7: Change in Meta (WhatsApp)

Templates, token and phone number stay the same. Only the website address changes:

1. developers.facebook.com → your app → **WhatsApp → Configuration → Webhook → Edit**:
   - Callback URL: `https://yourdomain.com/api/whatsapp/webhook`
   - Verify token: `mbverify7Kq2xP9d` (or the one the installer showed)
   - **Verify and save** → in Webhook fields, **messages** must be **Subscribed**.
2. Same app → **App settings → Basic**:
   - Privacy policy URL: `https://yourdomain.com/privacy-policy`
   - Terms of service URL: `https://yourdomain.com/terms-and-conditions`
   - App domains: `yourdomain.com` → **Save changes**.
3. WhatsApp Manager → **Phone numbers** → `+91 63662 30125` → **Profile** → Website: `https://yourdomain.com`.
4. Templates: **no change needed**. Ticket and terms links inside messages use the new domain by themselves.

## Step 8: Switch off Vercel

If Vercel stays on, two sites take bookings into two different databases.

- Vercel → project → **Settings → Git → Disconnect**, then pause or delete the project.
- The 8:30 PM reminder now runs on the server (no Vercel cron needed).

## Step 9 (optional): Automatic deploy on every GitHub push

1. In the SSH window (press Enter for every question):
```bash
ssh-keygen -t ed25519 -f ~/.ssh/github_deploy -N "" && cat ~/.ssh/github_deploy.pub >> ~/.ssh/authorized_keys && cat ~/.ssh/github_deploy
```
2. Copy everything it prints (from `-----BEGIN` to `END ... KEY-----`).
3. GitHub → repo → **Settings → Secrets and variables → Actions → New repository secret**:

| Name | Value |
|---|---|
| `VPS_HOST` | static IP |
| `VPS_USER` | `ubuntu` |
| `VPS_SSH_KEY` | the key you copied |

---

## Team alerts per branch

Payment-to-verify alerts, the admin copy of each confirmation and final bill, and enquiry alerts go to **the phone of the
booking's branch**, the same number shown on the website:

- Electronic City → +91 99029 23656
- BTM 1st Stage → +91 80504 60430

To change a number: Admin → Catalog → Branches → phone. `WHATSAPP_ADMIN_NUMBER` in `.env` is used only when a branch has no phone.

## Everyday commands

Always start with `cd /opt/moviebash`.

| Task | Command |
|---|---|
| **Update to the newest code** | `sudo bash deploy/update.sh` |
| Change a password / WhatsApp key | `sudo nano .env` → edit → Ctrl+O, Enter, Ctrl+X → `sudo bash deploy/update.sh` |
| See the logs | `sudo journalctl -u moviebash -f` (Ctrl+C to exit) |
| Restart | `sudo systemctl restart moviebash` |
| Backup now | `sudo runuser -u moviebash -- node scripts/db-backup.js` |
| Restore a backup | `sudo runuser -u moviebash -- node scripts/db-restore.js backups/FILE --yes && sudo systemctl restart moviebash` |
| Send tomorrow's reminders now | `curl -s -H "Authorization: Bearer $(sudo grep ^CRON_SECRET= .env \| cut -d= -f2-)" http://127.0.0.1:3000/api/cron/reminders` |
| Is it working? | `curl -s https://yourdomain.com/api/health` |
| Memory / disk | `free -h` / `df -h /` |

`update.sh` saves a backup, downloads the code, builds while the site stays on, restarts (a few seconds) and checks the site.

**Backups:** every night at 12 midnight in `/opt/moviebash/backups` (last 7 kept). Download one to your PC each week.
Also: Lightsail → instance → **Snapshots** → enable **automatic snapshots** (small extra cost) for a full-server copy.

## If something goes wrong

| Problem | Fix |
|---|---|
| SSH window closed during the install | Reconnect and run `cd /opt/moviebash && sudo bash deploy/lightsail-install.sh` (it keeps your `.env` and answers). Do not run `git clone` again. |
| No HTTPS / "not secure" | DNS not pointing to the static IP yet, or HTTPS (443) missing in the Lightsail firewall. Fix it, then `sudo systemctl restart caddy`. Check `sudo journalctl -u caddy -n 50`. |
| Site down | `sudo journalctl -u moviebash -n 100 --no-pager` and send me the output. |
| Build stops with "out of memory" / "Killed" | `free -h` must show 2 GB swap. Run `sudo bash deploy/update.sh` again. |
| WhatsApp not sending | Admin → WhatsApp log: read the error. Check token and template names in `.env`, then `sudo bash deploy/update.sh`. |
| `git pull` asks for a password | `sudo git remote set-url origin https://TOKEN@github.com/vj-mazu/mb_private_theatre.git` |

## Final checklist

- [ ] `/api/health` shows ok
- [ ] Home, Book, Gallery open on a phone
- [ ] Admin login works with the **new** password
- [ ] Admin → Catalog → Branches: Electronic City +91 99029 23656, BTM 1st Stage +91 80504 60430
- [ ] Test booking with a new number: "payment to verify" arrives to the guest, alert arrives to that branch's number
- [ ] Confirm → confirmation to guest + copy to the branch number
- [ ] Meta webhook saved with the new domain; privacy/terms URLs changed
- [ ] Vercel switched off
- [ ] Free uptime alert: https://uptimerobot.com → HTTP(s) → `https://yourdomain.com/api/health` every 5 minutes
