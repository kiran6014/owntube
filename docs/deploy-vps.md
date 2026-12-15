# Owntube on your own server (VPS), step by step

This guide puts Owntube on a rented Linux server at **https://owntube.kkk6014.xyz**, with an automatic HTTPS certificate, a firewall, daily backups and easy updates. The server is set up so that **more apps can be added later**, each on its own subdomain (see *Adding another app*).

Written for: Ubuntu 24.04 LTS, 1 vCPU, 4 GB RAM, 100 GB disk (readyserver.sg), domain at GoDaddy, and a Windows laptop. It takes about an hour the first time. You never need to send anyone your passwords or keys: everything below runs on your own laptop and server.

## Before you start

**Two places to type commands.** Every command block says where it goes:

- 💻 **Laptop (PowerShell)**: on Windows, press Start, type *PowerShell*, open *Windows PowerShell*.
- 🌐 **Server (SSH)**: a PowerShell window that is logged in to the server. The line before your cursor looks like `deploy@yourserver:~$`.

**Copy and paste.** In PowerShell and in the SSH window, paste with a **right-click** (or `Ctrl+V`). Paste one block at a time and wait until the cursor comes back.

**Words to replace.** `SERVER_IP` means your server's IP address (from the readyserver.sg welcome email or control panel, four numbers such as `203.0.113.25`). Wherever you see it, type your own IP instead.

**Editing a file on the server** uses `nano`: move with the arrow keys, type normally, then save with `Ctrl+O`, `Enter`, and close with `Ctrl+X`.

**What you'll have at the end:**

```
Internet ──► ports 80/443 ──► Caddy (HTTPS for every app)
                                 ├── owntube.kkk6014.xyz ──► Owntube container
                                 └── (later) app2.kkk6014.xyz ──► another container

/srv/caddy/                 Caddy's settings, one small file per app in sites/
/srv/apps/owntube/          Owntube (from GitHub) and its .env
/srv/apps/owntube/data/     your library, accounts and uploaded videos
/srv/backups/owntube/       a dated copy of data/ for each of the last 14 days
```

The apps are not reachable on any port of their own. Only Caddy is, and it only forwards the subdomains you list.

## 1. Point the subdomain at the server (GoDaddy)

Do this first: it can take a few minutes to an hour to reach everyone, and HTTPS only works once it has.

1. Sign in at godaddy.com, open **My Products**, and next to **kkk6014.xyz** choose **DNS** (or *Manage DNS*).
2. **Add New Record**:
   - Type: **A**
   - Name: **owntube**
   - Value (Points to): **SERVER_IP**
   - TTL: **1/2 hour** (the default is fine)
3. Save.

Check it later from 💻 **Laptop (PowerShell)**:

```powershell
nslookup owntube.kkk6014.xyz 8.8.8.8
```

When the answer's last *Address* is your server's IP, it's ready.

## 2. Make an SSH key on your laptop

An SSH key replaces the server password: a lock file on the server, and the only key to it on your laptop.

💻 **Laptop (PowerShell)**:

```powershell
ssh-keygen -t ed25519 -C "laptop"
```

Press `Enter` to accept the file name. Then type a **passphrase** (a password for the key; nothing shows while you type) and again to confirm. This makes two files in `C:\Users\<you>\.ssh\`: `id_ed25519` (private: never share or copy it anywhere) and `id_ed25519.pub` (public: safe to put on servers).

If it says the file already exists, you already have a key: answer `n` and use it.

## 3. First login and a user for yourself

Logging in as `root` all the time is risky, so you make your own user, `deploy`, that can become root with `sudo` when needed.

💻 **Laptop (PowerShell)**, log in with the root password from readyserver.sg:

```powershell
ssh root@SERVER_IP
```

The first time, answer `yes` to *Are you sure you want to continue connecting*. Type the root password (nothing shows while you type). You're now on the server.

🌐 **Server (SSH, as root)**:

```bash
apt update && apt upgrade -y
adduser deploy
usermod -aG sudo deploy
```

`adduser` asks for a password for `deploy` (you'll need it for `sudo`; keep it in your password manager), then for a name and phone numbers: press `Enter` to skip those, then `Y`.

If `apt upgrade` shows a purple screen about restarting services, press `Enter`.

Set the server clock to your time zone, so backups run at night for you (pick yours from `timedatectl list-timezones`, for example `America/Toronto`):

```bash
timedatectl set-timezone America/Toronto
```

Type `exit` to log out.

## 4. Put your key on the server

💻 **Laptop (PowerShell)**: this sends your **public** key to the new user (it asks for the root password once more):

```powershell
type $env:USERPROFILE\.ssh\id_ed25519.pub | ssh root@SERVER_IP "mkdir -p /home/deploy/.ssh && cat >> /home/deploy/.ssh/authorized_keys && chown -R deploy:deploy /home/deploy/.ssh && chmod 700 /home/deploy/.ssh && chmod 600 /home/deploy/.ssh/authorized_keys"
```

Give the server a short name, `vps`, so you can type `ssh vps` from now on:

```powershell
Add-Content -Path $env:USERPROFILE\.ssh\config -Value "`nHost vps`n    HostName SERVER_IP`n    User deploy`n"
ssh vps
```

It asks for your **key passphrase** (not a server password). If you see `deploy@...:~$`, the key works. Keep this window open for the next step.

## 5. Turn off password and root logins

Now that the key works, stop anyone from trying passwords on your server.

🌐 **Server (SSH)**:

```bash
sudo tee /etc/ssh/sshd_config.d/00-hardening.conf > /dev/null <<'EOF'
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
EOF
sudo sshd -t && sudo systemctl restart ssh
```

(`sudo` asks for the `deploy` password from step 3.)

**Test before closing anything**: open a **second** PowerShell window on the laptop and run `ssh vps`. If it logs in, all is well. If it doesn't, use the first window (still logged in) to undo with `sudo rm /etc/ssh/sshd_config.d/00-hardening.conf && sudo systemctl restart ssh`, then look again at step 4. If you're ever locked out, readyserver.sg's control panel has a web *console* that works without SSH.

## 6. Firewall: only SSH, HTTP and HTTPS

🌐 **Server (SSH)**:

```bash
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443
sudo ufw enable
sudo ufw status
```

Answer `y`. The status should list `OpenSSH`, `80/tcp` and `443` only. (Port 443 is opened for TCP and UDP, so browsers can use the faster HTTP/3.)

**Good to know:** Docker can open ports *past* this firewall. That's why the apps in this guide never publish a port of their own (no `ports:` in their compose files): only Caddy does, for 80 and 443.

If readyserver.sg's control panel has its own firewall too, allow the same three ports there.

## 7. Install Docker and prepare the folders

🌐 **Server (SSH)**:

```bash
sudo apt install -y git rsync
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker deploy
sudo mkdir -p /srv/apps /srv/caddy /srv/backups
sudo chown deploy:deploy /srv/apps /srv/caddy /srv/backups
exit
```

Log in again so the new `docker` group applies, 💻 **Laptop**: `ssh vps`. Then 🌐 **Server**:

```bash
docker run --rm hello-world
docker network create web
```

`hello-world` prints *Hello from Docker!*. The `web` network is the private link between Caddy and the apps.

## 8. Get Owntube

🌐 **Server (SSH)**:

```bash
cd /srv/apps
git clone https://github.com/kiran6014/owntube.git
cd owntube
mkdir -p data
cp .env.example .env
id
```

`id` prints something like `uid=1000(deploy) gid=1000(deploy)`. Remember the two numbers.

Open the settings file:

```bash
nano .env
```

Change these lines (and leave the rest as they are):

```ini
# Use the server settings (no open port, trust Caddy, HTTPS-only cookies).
COMPOSE_FILE=docker-compose.yml:docker-compose.vps.yml

# Your own PIN, asked once on every new device. Not the example value.
ACCESS_PIN=choose-your-own

# The uid and gid numbers from `id`.
PUID=1000
PGID=1000

OWNTUBE_URLS=https://owntube.kkk6014.xyz
```

For `COMPOSE_FILE`, find the line `# COMPOSE_FILE=...` and delete the `#` and the space in front. `OWNTUBE_PORT` is not used on the server and can stay. Save (`Ctrl+O`, `Enter`) and close (`Ctrl+X`).

The Telegram lines are in step 11. Don't start Owntube yet if you're moving your laptop library (step 10).

## 9. Caddy: HTTPS for all your apps

Caddy gets a free certificate from Let's Encrypt for each subdomain and renews it by itself. Its starting files are in the Owntube repository; copy them to their own folder, because Caddy serves every app, not only Owntube.

🌐 **Server (SSH)**:

```bash
cp -r /srv/apps/owntube/deploy/caddy/. /srv/caddy/
cat > /srv/caddy/sites/owntube.caddy <<'EOF'
owntube.kkk6014.xyz {
	reverse_proxy owntube:3000
}
EOF
cd /srv/caddy
docker compose up -d
```

`owntube:3000` is the Owntube container's name and its port inside Docker. Caddy will get the certificate as soon as Owntube runs and the DNS from step 1 points here.

## 10. Bring your library from the laptop (optional)

Skip this to start with an empty Owntube. Otherwise move your whole `data` folder **before the first start on the server** (it holds accounts, library, playlists, notes, Telegram bots, extension tokens and uploaded videos).

1. 💻 **Laptop**: stop Owntube (`Ctrl+C` in its window). From now on, use the server copy only, so the two don't drift apart.
2. 💻 **Laptop (PowerShell)**: go to the folder you run `npm.cmd start` in (change the path if yours is different), and copy:

   ```powershell
   cd $HOME\owntube
   scp -r .\data vps:/srv/apps/owntube/
   ```

   This can take a while if you uploaded many videos.

3. 🌐 **Server (SSH)**: check it arrived: `ls /srv/apps/owntube/data` shows `library.json`, `accounts.json`, `uploads` and so on.

**Already started the server copy?** Stop it first and keep its fresh data aside: `cd /srv/apps/owntube && docker compose down && mv data data-fresh && mkdir data`, then copy as above and start again (step 12).

Your laptop's `data` folder stays where it is, as an extra copy.

## 11. Telegram import (optional)

If you used the Telegram bot through environment variables, put the same values in the server's `.env` (🌐 `cd /srv/apps/owntube && nano .env`):

```ini
TELEGRAM_BOT_TOKEN=123456:ABC...
TELEGRAM_USER_ID=123456789
TELEGRAM_PLAYLIST=Tinbox
```

Bots made on Owntube's **Telegram page** come along in `data/` (step 10) with nothing to type.

**Only one copy of Owntube may use a bot at a time.** If the laptop copy still runs with the same token, Telegram refuses one of them (*409 Conflict* in the logs). Keep the laptop copy stopped, or remove the token there.

## 12. Start Owntube

🌐 **Server (SSH)**:

```bash
cd /srv/apps/owntube
docker compose up -d --build
docker compose logs owntube
```

The first build takes a few minutes. The logs end with *Owntube is running in Docker.*

Open **https://owntube.kkk6014.xyz** on your laptop. Enter your `ACCESS_PIN`, then:

- **With your laptop library (step 10)**: log in with your usual email and password.
- **Fresh start**: create the Admin account. The page asks for a **setup code**, shown in the logs: `docker compose logs owntube | grep "setup code"`.

The padlock in the address bar means HTTPS works. Phones and iPads now use the same address from anywhere; Tailscale is no longer needed for Owntube.

## 13. Chrome extension: new address

If a child's Chrome runs the **Owntube Activity** extension, point it at the server. The token moves with `data/` (step 10), so only the address changes.

1. In that Chrome, click the puzzle piece › **Owntube Activity** › **Settings**.
2. **Owntube address**: `https://owntube.kkk6014.xyz`
3. Leave the token as it is and press **Save and test**. It says *Connected for <name>*.

Started with a fresh server instead? Make a new token on **👪 Family** › the child's card › **🌐 Chrome extension**, and paste both.

If you set the address with Chrome policy (registry `serverUrl`), change that value instead.

## 14. Daily backups

A small script copies an app's data folder to `/srv/backups/<app>/<date>/` every night and keeps the last 14 days. Files that didn't change (most videos) are stored once, so 14 days of backups take little more space than one.

🌐 **Server (SSH)**: install the script, then run it once to check:

```bash
sudo install -m 755 /srv/apps/owntube/deploy/backup/backup-app.sh /usr/local/bin/backup-app
backup-app owntube /srv/apps/owntube/data 14
ls /srv/backups/owntube
```

It prints *saved /srv/backups/owntube/<today>*. Now make it run every night at 3:30:

```bash
crontab -e
```

If asked for an editor, type `1` (nano). Go to the very end of the file and add this line:

```
30 3 * * * /usr/local/bin/backup-app owntube /srv/apps/owntube/data 14 >> /srv/backups/backup.log 2>&1
```

Save and close. See how the nightly runs went with `tail /srv/backups/backup.log`.

**Keep a copy off the server too**, because these backups live on the same disk. Now and then, 💻 **Laptop (PowerShell)**:

```powershell
scp -r vps:/srv/backups/owntube/latest/ "$HOME\Documents\owntube-backup"
```

Also handy: **⚙ Settings & backup › Export data** in Owntube downloads a small file with the library, playlists and notes (without the video files).

**Restoring a day**: stop Owntube, copy that day back, start again (🌐 Server):

```bash
cd /srv/apps/owntube
docker compose down
mv data data-broken
cp -a /srv/backups/owntube/2026-12-20 data
docker compose up -d
```

Check disk space with `df -h /`.

## 15. Updating

**Owntube**, when there's a new version on GitHub (🌐 Server):

```bash
cd /srv/apps/owntube
git pull
docker compose up -d --build
docker image prune -f
```

Your `data/` and `.env` are never touched. If `git pull` complains about local changes, run `git status` to see which file; `.env` and `data/` are never the cause.

**The server's own software**: Ubuntu installs security updates by itself every day. For everything else, once a month or so:

```bash
sudo apt update && sudo apt upgrade -y
```

If that ends with *System restart required* (or `ls /var/run/reboot-required` finds the file), restart with `sudo reboot`; everything comes back on its own (step 16).

**Caddy**:

```bash
cd /srv/caddy
docker compose pull
docker compose up -d
```

## 16. Starting after a reboot

Nothing to do: Docker starts with the server, and Caddy and Owntube have `restart: unless-stopped`, so they start with it. The backup runs from cron. To see it for yourself:

```bash
sudo reboot
```

Wait a minute, `ssh vps` again, and run `docker ps`: `caddy` and `owntube` show *Up*.

`docker compose down` (or `stop`) keeps an app stopped, also after reboots, until you `docker compose up -d` it again.

## Adding another app

Each app gets its own folder in `/srv/apps`, its own subdomain, its own data folder and its own backup line. Caddy is shared.

1. **DNS** (GoDaddy, step 1): another **A** record, for example Name `notes`, Value `SERVER_IP`.
2. **The app's folder**: 🌐 `cd /srv/apps && git clone <its repository> notes && cd notes` (or `mkdir /srv/apps/notes`).
3. **Its compose file** (`compose.yml` or `docker-compose.yml`) must join the `web` network and must **not** publish ports. The minimum looks like this:

   ```yaml
   services:
     notes:
       image: example/notes:latest   # or build: .
       container_name: notes
       restart: unless-stopped
       volumes:
         - ./data:/data              # wherever the app keeps its data
       networks:
         - web

   networks:
     web:
       external: true
   ```

   If the app's own compose file has a `ports:` section, remove it (or override it like Owntube's `docker-compose.vps.yml` does), so it's reachable only through Caddy.

4. **Start it**: `docker compose up -d`.
5. **Tell Caddy**: one file per app, with the app's container name and the port it listens on **inside** its container (see its documentation; `/srv/caddy/sites/app.caddy.example` is a template):

   ```bash
   cat > /srv/caddy/sites/notes.caddy <<'EOF'
   notes.kkk6014.xyz {
   	reverse_proxy notes:8080
   }
   EOF
   cd /srv/caddy && docker compose exec -w /etc/caddy caddy caddy reload
   ```

6. **Back it up**: `crontab -e` and add a line like Owntube's:

   ```
   45 3 * * * /usr/local/bin/backup-app notes /srv/apps/notes/data 14 >> /srv/backups/backup.log 2>&1
   ```

With 4 GB of memory there's room for several small apps: Owntube uses about 100–150 MB and Caddy about 30 MB. `docker stats` shows what each one uses.

## If something goes wrong

| What you see | What to check |
| ------------ | ------------- |
| The browser can't connect, or warns about the certificate | DNS (step 1) points to the server: `nslookup owntube.kkk6014.xyz 8.8.8.8`. Ports 80 and 443 are open (step 6, and the provider's panel firewall). Caddy's log: `cd /srv/caddy && docker compose logs caddy`. Let's Encrypt limits retries, so after fixing DNS give it a few minutes. |
| *502 Bad Gateway* | Owntube isn't running or isn't on the `web` network: `docker ps`, then `cd /srv/apps/owntube && docker compose logs owntube`. Check `COMPOSE_FILE` in `.env` (step 8). |
| Owntube stops right away, *ACCESS_PIN is still the example value* | Set your own `ACCESS_PIN` in `.env`. |
| Uploads fail with *permission denied* | `PUID` / `PGID` in `.env` must match `id`, and `data/` must belong to `deploy`: `sudo chown -R deploy:deploy /srv/apps/owntube/data`, then `docker compose up -d`. |
| Telegram: *409 Conflict* in the logs | Another copy (your laptop) uses the same bot. Stop it (step 11). |
| `ssh vps` says *Permission denied (publickey)* | You're on a different computer or the key file changed. Use readyserver.sg's web console to log in and add the new public key to `/home/deploy/.ssh/authorized_keys`. |
| `docker: permission denied` | Log out and in again after step 7 (`exit`, then `ssh vps`). |

Everything else about Owntube (environment variables, where data is stored, accounts) is in the [README](../README.md).
