# Migrating tss-camp to Timeweb Cloud (Russian hosting)

Goal: the `tenniscamp.social` site opens in Russia without a VPN, with all features
(leads, lead scoring, analytics, funnel, inline CMS, social proof, media upload).

Architecture after the migration:
- static files from `final/` + 9 functions wrapped in a single Node process (`server/server.mjs`);
- `@netlify/blobs` is replaced by local on-disk storage (`server/blobs-local.mjs`)
  via a loader hook — **the original functions are unchanged**, the Netlify version
  stays working as a fallback during the migration;
- the server has no dependencies, all you need is Node ≥ 20.6.

---

## What is needed from whom

**Client (one-time, ~10 min):**
1. Signs up for Timeweb Cloud, links a card.
2. Creates a **cloud server** (Ubuntu, the smallest plan) OR App Platform.
3. Sends access: SSH (IP + root password/key) or an API token.

**Access to the domain** `tenniscamp.social` (Namecheap) — for step 6.

**We do the rest.**

---

## Steps (on the Ubuntu server)

```bash
# 1. Node 20+ (if not already installed)
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs

# 2. Project code
sudo mkdir -p /opt/tss-camp && cd /opt/tss-camp
# upload the repository contents here (git clone / rsync / scp)
# the server needs no dependencies, but if you want the Netlify fallback:
npm install --omit=dev   # optional

# 3. Config
cp server/.env.example .env
nano .env   # set TSS_ADMIN_PASSWORD, TSS_SESSION_TOKEN, TSS_DATA_DIR

# 4. Auto-start via systemd
sudo cp deploy/tss-camp.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now tss-camp
journalctl -u tss-camp -f   # check that it started
curl -I http://localhost:8080/   # 200 OK
```

## Step 5. nginx + HTTPS (domain → Node)

```nginx
# /etc/nginx/sites-available/tss-camp
server {
    server_name tenniscamp.social www.tenniscamp.social;
    client_max_body_size 12m;   # for image uploads (function limit is 8 MB)
    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```
```bash
sudo ln -s /etc/nginx/sites-available/tss-camp /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d tenniscamp.social -d www.tenniscamp.social   # free SSL
```

## Step 5.5. Transferring accumulated data from Netlify (one-time)

So that leads/analytics/content/images are not lost:
```bash
# on a machine with access to Netlify (a personal access token is required)
NETLIFY_SITE_ID=72a7e6bc-ccee-41e3-950a-7ff037f045d9 \
NETLIFY_API_TOKEN=xxxxx \
TSS_DATA_DIR=/var/lib/tss-camp/data \
  npm run export-from-netlify
```
The script downloads all stores (`leads`, `analytics`, `site-content`, `site-assets`)
into the local storage format. After that the new site immediately has all the data.

## Step 6. Switching the domain (do this last!)

Only once everything has been verified on the temporary IP:
1. In Namecheap (DNS `tenniscamp.social`) change the records:
   - `A @ → <Timeweb server IP>`
   - `A www → <Timeweb server IP>` (or CNAME)
2. Wait for DNS to propagate (minutes to hours).
3. Do **not** delete Netlify yet — it's a one-minute rollback if something goes wrong.

---

## Acceptance checklist (what to verify before switching the domain)

- [ ] `GET /` — the landing page opens
- [ ] Submitting a lead from the form → it arrives in `/admin`
- [ ] `/admin` is password-protected, analytics and funnel are computed
- [ ] The inline editor (`?edit`) saves text and "Program and prices"
- [ ] Image upload in the editor works, the image is served
- [ ] The social-proof widget shows the latest leads
- [ ] The site opens from Russia **without a VPN** (test from a Russian IP)

## Local run (for development)

```bash
TSS_ADMIN_PASSWORD=test TSS_SESSION_TOKEN=sess TSS_DATA_DIR=/tmp/tss-data \
  npm start
# http://localhost:8080
```
