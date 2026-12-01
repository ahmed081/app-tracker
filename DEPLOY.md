# Deploying on a Linux server with Docker

Three containers, built from this repository:

| Container | Image | Listens on | Role |
|---|---|---|---|
| `collector` | `app-tracker-collector` | nothing | Reads the Apple charts, writes the history |
| `backend` | `app-tracker-backend` | `BACKEND_BIND` (default `127.0.0.1:8084`, server only) | API, event engine, app details |
| `frontend` | `app-tracker-frontend` | `FRONTEND_BIND` (default `127.0.0.1:3003`) | The web app; Nginx forwards `/api` to the backend |

The database is **not** in Docker. All three use the PostgreSQL named in `.env`, which is the existing `app_tracker_db` today. To set up a new database instead, see section 8.

```
browser ──HTTPS──► Caddy (host, :443) ──► frontend :3003 ──/api──► backend :8084 ──┐
                                                                  collector ───────┴──► PostgreSQL
```

## 1. What the server needs

- **Linux:** Ubuntu 22.04/24.04 or Debian 12, 64-bit.
- **Memory:** 2 GB RAM or more. The backend image is compiled on the server with Maven, which is the heaviest step. Running all three takes about 700 MB.
- **Disk:** 5 GB free.
- **Network:** outgoing access to `itunes.apple.com` and to the database (port 5432).
- **Domain (optional):** a domain name pointing at the server, for HTTPS.

## 2. Install Docker

```bash
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER      # then log out and back in
docker compose version             # needs v2.20 or newer
```

## 3. Copy the project to the server

`.env` is git-ignored, so it never travels with the code. Copy it separately, as shown below.

**Option A: a private Git repository (recommended; updates become `git pull`).**

On your PC:
```bash
git add -A && git commit -m "Docker deployment"
git remote add origin git@github.com:YOU/app-tracker.git    # a PRIVATE repository
git push -u origin main
```

On the server:
```bash
git clone git@github.com:YOU/app-tracker.git ~/app-tracker
```

**Option B: copy an archive (no Git hosting).**

On your PC, from the project folder in Git Bash. Commit first, because `git archive` only takes committed files.
```bash
git archive --format=tar.gz -o app-tracker.tar.gz HEAD
scp app-tracker.tar.gz user@SERVER:~
ssh user@SERVER 'mkdir -p ~/app-tracker && tar -xzf ~/app-tracker.tar.gz -C ~/app-tracker'
```

**Then, in both cases, copy `.env`:**
```bash
scp .env user@SERVER:~/app-tracker/.env
ssh user@SERVER 'chmod 600 ~/app-tracker/.env'
```

## 4. The `.env` file

`.env` in the project root is already filled in from your local settings. `.env.example` lists every variable with comments.

| Variable | What it is |
|---|---|
| `COLLECTOR_DATABASE_URL` | The collector's login, as `postgres://user:password@host:5432/db`. Symbols in the password must be URL-encoded. |
| `BACKEND_JDBC_URL` | `jdbc:postgresql://host:5432/db`, without a password. |
| `BACKEND_DB_USER` / `BACKEND_DB_PASSWORD` | The backend's login. The password is written as is, not encoded. |
| `ADMIN_KEY` | Protects the Settings menu. A random key was generated. The web app asks for it the first time you save something in Settings. Empty means anyone who can open the site can change the settings. |
| `USER_AGENT` | Sent to Apple with every request. Keep a contact address in it. |
| `CORS_ORIGINS` | Only needed if a web app on another address calls the API directly. |
| `BACKEND_JAVA_OPTS` | Backend memory, `-Xmx512m` by default. |
| `FRONTEND_BIND` | `127.0.0.1:3003` behind Caddy (section 6), or `3003` (or `80`) for plain HTTP without a domain. |
| `BACKEND_BIND` | `127.0.0.1:8084`: the API on the server only, for checks. Inside Docker the backend always uses 8080. |

If a value contains `$`, `#` or spaces, keep it in single quotes, as `.env` already does.

## 5. Start

**Stop your local collector and backend first.** They must not run against the same database as the server:
- A second collector refuses to start: "Another collector is already running". It would restart in a loop.
- Two backends would both turn readings into events, which creates duplicate events.

Then, on the server:
```bash
cd ~/app-tracker
docker compose up -d --build            # first build: about 5–10 minutes
docker compose ps                       # all three "running"
docker compose logs -f collector backend
```

**Check the services:**
```bash
curl -s localhost:8084/actuator/health          # {"status":"UP"}
curl -s localhost:3003/api/charts | head -c 300 # the API, through the web app's Nginx
```

**Expected logs:**
- The collector logs `collector started`, then one line per chart it reads.
- The backend logs `Started ...Application`.

`restart: unless-stopped` brings all three back after a crash or a server reboot.

## 6. Open it to the internet

### With a domain and HTTPS (recommended)

1. Point the domain's DNS `A` record at the server's IP.
2. Keep `FRONTEND_BIND=127.0.0.1:3003` in `.env`.
3. Install Caddy on the server itself, not in Docker. Caddy fetches the certificate and renews it automatically:

```bash
sudo apt install -y debian-keyring debian-archive-keyring apt-transport-https curl
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo apt update && sudo apt install -y caddy

sudo tee /etc/caddy/Caddyfile >/dev/null <<'EOF'
rankline.example.com {
    encode gzip
    reverse_proxy 127.0.0.1:3003
}
EOF
sudo systemctl reload caddy
```

Open `https://rankline.example.com`.

### Without a domain (plain HTTP, for a quick test)

Set `FRONTEND_BIND=3003` in `.env`, run `docker compose up -d`, and open `http://SERVER-IP:3003` (allow it in the firewall: `sudo ufw allow 3003/tcp`). The admin key travels in clear text over HTTP, so switch to a domain before relying on it.

### Firewall

```bash
sudo ufw allow 22/tcp && sudo ufw allow 80/tcp && sudo ufw allow 443/tcp
sudo ufw enable
```

Ports that Docker publishes skip `ufw`. That is why the backend and the web app listen on `127.0.0.1` only, unless you set `FRONTEND_BIND=3003` (or `80`).

## 7. The database

The schema already exists in `app_tracker_db`, so there is nothing to run.

**If PostgreSQL runs on the same server:**
- The containers reach it through the server's IP, as in `.env`.
- PostgreSQL must listen on that address (`listen_addresses` in `postgresql.conf`).
- `pg_hba.conf` must allow the Docker network:
  ```
  host  app_tracker_db  app_tracker_user  172.16.0.0/12  scram-sha-256
  ```
- Then `sudo systemctl reload postgresql`.

**If PostgreSQL is reachable from the internet on port 5432:** close that port to everything except the servers that need it. Use `ufw` on the database server, or your provider's firewall.

**Backups.** A daily dump, keeping 14 days. Add it to the server's crontab with `crontab -e`:
```
30 3 * * * cd ~/app-tracker && mkdir -p backups && docker compose --profile tools run --rm -T backup > backups/db-$(date +\%F).dump && find backups -name 'db-*.dump' -mtime +14 -delete
```
Try it once by hand first: `docker compose --profile tools run --rm -T backup > backups/test.dump && ls -lh backups`.
To restore: `pg_restore --clean --if-exists -d <url> backups/db-YYYY-MM-DD.dump`.

## 8. Option: setting up a new database

Only needed for a new, empty database; `app_tracker_db` already has everything. Run the scripts once, as the database owner, from the project folder:

```bash
DB=postgres://OWNER:PASSWORD@HOST:5432/apptracker      # an existing, empty database
psql "$DB" -v ON_ERROR_STOP=1 -f collector/db/schema.sql -f collector/db/seed.sql
# Optional least-privilege logins for the collector and the backend:
psql "$DB" -v ON_ERROR_STOP=1 -v collector_password=pw-c -f collector/db/create-user.sql
psql "$DB" -v ON_ERROR_STOP=1 -v backend_password=pw-b -f backend/db/create-backend-user.sql
psql "$DB" -v ON_ERROR_STOP=1 -f backend/db/schema.sql -f backend/db/management.sql -f backend/db/watchlist.sql \
    -f backend/db/radar.sql
# Google Play (milestone 11), after the backend's scripts, then its extras (milestone 11.1):
psql "$DB" -v ON_ERROR_STOP=1 -f collector/db/play.sql -f collector/db/play_extras.sql -f collector/db/play_app_page.sql
```

**Existing database, before deploying the watchlist** (milestone 9): run `backend/db/watchlist.sql` once as the owner. It is safe to run again. Without it, the watchlist page and the Follow buttons fail; the rest of the site keeps working.

```bash
psql "$DB" -v ON_ERROR_STOP=1 -f backend/db/watchlist.sql
```

**Existing database, before deploying alerts** (milestone 9 step 2): back the database up, then run `backend/db/watchlist.sql` **again** as the owner, then deploy the new backend and frontend together. The new run adds the `DEVELOPER` watch kind (a `developer_id` column on `watch` and new checks); it changes no existing row, is safe to run again, and grants rights only to the roles that exist (no DELETE). Without it, the new backend's watchlist, Follow buttons and alerts fail; the rest of the site keeps working. Alerts are computed at read time: nothing else is stored but each store's "last seen" time (`setting` keys `alerts_seen_at.apple` and `alerts_seen_at.play`). The collector does not change.

```bash
psql "$DB" -v ON_ERROR_STOP=1 -f backend/db/watchlist.sql
docker compose up -d --build backend frontend
```

**Existing database, before deploying the Radar** (milestone 10): run `backend/db/radar.sql` once as the owner, after `management.sql`. It is safe to run again: it creates the themes and dismissals tables, adds the seed themes it does not find, and grants `app_backend` its rights only when that role exists (a database with a single owner login needs none). Without it, the Radar page fails; the rest of the site keeps working.

```bash
psql "$DB" -v ON_ERROR_STOP=1 -f backend/db/radar.sql
```

**Existing database, before deploying Google Play** (milestone 11): back the database up, stop the collector, run `collector/db/play.sql` once as the owner (after the backend's scripts), then deploy the new collector and backend together. The new backend reads the store columns, so it needs the script first. (A trigger in the script keeps the old collector able to add Apple apps, but stopping it is still the safe order.) The script is safe to run again. It adds the store dimension, which leaves every Apple id, chart key and switch unchanged, and seeds Google Play's game categories and country switches, all switched off. Do not switch a Play chart on before the backend's Play support (milestone 11, step 3) is deployed.

```bash
docker compose stop collector
psql "$DB" -v ON_ERROR_STOP=1 -f collector/db/play.sql
docker compose up -d --build collector backend
```

**Existing database, before deploying the Google Play extras** (milestone 11.1): back the database up, stop the collector, run `collector/db/play_extras.sql` once as the owner (after `play.sql`), then deploy the new collector, backend and frontend together. The new collector and the new backend both need the script first: the collector counts its details budget with a new column (`raw_play_details.requested_by`), and the backend reads the new tables. The script is safe to run again. It adds the extras' raw table (`raw_play_extra`), the derived daily tables (status, installs, similar apps, developer apps, reviews, search suggestions) and `app_metadata_version.installs_max`, and grants rights only to the roles that exist (no DELETE). The App Store side does not change.

```bash
docker compose stop collector
psql "$DB" -v ON_ERROR_STOP=1 -f collector/db/play_extras.sql
docker compose up -d --build collector backend frontend
```

**Existing database, before deploying the Google Play app page** (milestone 11.2): back the database up, then run `collector/db/play_app_page.sql` once as the owner (after `play_extras.sql`), then deploy the new backend and frontend together. The new backend needs the script first: it writes listing changes (`play_listing_change`) and developer reply times (`play_review_text.reply_at`). The script is safe to run again and grants rights only to the roles that exist (no DELETE). The collector does not change, and neither does the App Store side.

```bash
psql "$DB" -v ON_ERROR_STOP=1 -f collector/db/play_app_page.sql
docker compose up -d --build backend frontend
```

Every extra is **off** after deploying. Switch them on one at a time in **Settings → Play extras** (Google Play part), and watch the request count on **Settings → Status**. The extras share an hourly request budget (default 200), and the collector serves charts and app details first. A job that fails 3 times in a row pauses on its own for 6 hours. The collector variable `PLAY_EXTRAS_PER_PASS` (default 10 requests per one-minute pass) is optional; to change it, add it under the collector's `environment` in `docker-compose.yml`.

**Review texts** are a sample of the newest English reviews, kept without any reviewer data. To keep only the last 90 days of texts, run the script below as the owner from time to time, for example monthly. The daily counts stay. It is the only script that deletes anything, and it deletes review texts only:

```bash
psql "$DB" -v ON_ERROR_STOP=1 -f collector/db/prune-play-reviews.sql
```

This creates the tables and the starting configuration (PH Board/Card/Casino). Then point `COLLECTOR_DATABASE_URL` and `BACKEND_*` in `.env` at it. Use letters, digits, `-` and `_` only in passwords.

## 9. Everyday commands

```bash
docker compose ps                         # status
docker compose logs -f --tail=100 backend # logs (also: collector, frontend)
docker compose restart backend            # restart one service
docker compose down                       # stop everything (the data stays in the database)
```

**Update to a new version:**
```bash
git pull                                  # or copy a new archive (section 3)
docker compose up -d --build              # rebuilds and restarts only what changed
docker image prune -f                     # remove old images
```

After an update that changes SQL files in `collector/db/` or `backend/db/`, apply them by hand as the database owner. The app never changes the schema itself.

## 10. Troubleshooting

| Symptom | Cause and fix |
|---|---|
| `set COLLECTOR_DATABASE_URL in .env` | `.env` is missing or not in the folder where you run `docker compose`. |
| Backend `Connection refused` / `timeout` to the database | Firewall, `listen_addresses` or `pg_hba.conf` (section 7). Test it with `docker run --rm postgres:16 pg_isready -h HOST -p 5432`. |
| Backend `password authentication failed` | `BACKEND_DB_PASSWORD` is wrong, or has a `$` without single quotes. |
| Collector `Another collector is already running` | Another collector uses the same database, maybe the one on your PC. Stop it. |
| Collector `password authentication failed` but the backend works | A symbol in the password is not URL-encoded in `COLLECTOR_DATABASE_URL`. |
| `Bind for 0.0.0.0:8084 failed: port is already allocated` | Another program or container uses that port. Find it with `sudo ss -ltnp | grep :8084` and `docker ps --format '{{.Names}} {{.Ports}}'`, then pick a free port in `BACKEND_BIND` / `FRONTEND_BIND`. |
| Web app shows "Couldn't load" everywhere | Look at `docker compose logs backend`. The web app only forwards `/api` to the backend. |
| Settings asks for a key | Enter `ADMIN_KEY` from `.env`. The browser keeps it until the tab is closed. |
| Build stops with `Killed` | Not enough memory to build the backend. Add swap: `sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile`. |
