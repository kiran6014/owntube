#!/usr/bin/env bash
# Automatic deploy of Owntube on the server, run by GitHub Actions after a merge
# to main (.github/workflows/deploy.yml). Guide: docs/deploy-vps.md, step 17.
#
# Installed as /usr/local/bin/owntube-deploy. GitHub's deploy key may run only
# this script (authorized_keys "restrict,command=..."), whatever it asks for.
# You can also run it yourself on the server: owntube-deploy
#
# 1. back up data/         4. check https://<domain>/healthz through Caddy
# 2. git pull --ff-only    5. if that fails: go back to the previous commit,
# 3. rebuild and restart      rebuild, check again, and report the failure
#
# Settings (optional, in the environment): APP_DIR, HEALTH_HOST, KEEP_DAYS.
set -euo pipefail

APP_DIR=${APP_DIR:-/srv/apps/owntube}
HEALTH_HOST=${HEALTH_HOST:-owntube.kkk6014.xyz}
KEEP_DAYS=${KEEP_DAYS:-14}
BACKUP_APP=${BACKUP_APP:-/usr/local/bin/backup-app}
LOG=${DEPLOY_LOG:-$HOME/owntube-deploy.log}

# Everything goes to GitHub's log (through SSH) and to $LOG on the server.
exec > >(tee -a "$LOG") 2>&1
say() { echo "$(date '+%F %T') $*"; }

# One deploy at a time.
exec 9>"${TMPDIR:-/tmp}/owntube-deploy.lock"
if ! flock -w 600 9; then
  say "Another deploy is still running. Stopped."
  exit 1
fi

cd "$APP_DIR"

# Checks the site through Caddy on this server (no trip out to the internet).
healthy() {
  local i
  for i in $(seq 1 30); do
    if curl -fsS --max-time 5 --resolve "$HEALTH_HOST:443:127.0.0.1" "https://$HEALTH_HOST/healthz" >/dev/null 2>&1; then
      return 0
    fi
    sleep 3
  done
  return 1
}

rebuild() {
  docker compose up -d --build --remove-orphans
}

say "Deploy of Owntube starts."

# A changed tracked file would be lost on a rollback: stop instead.
# (.env and data/ are not tracked by git, so they never count.)
if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  say "Files in $APP_DIR were changed by hand. Nothing deployed. See them with: git status"
  git status --short --untracked-files=no
  exit 1
fi

before=$(git rev-parse HEAD)

say "Backing up data/ ..."
"$BACKUP_APP" owntube "$APP_DIR/data" "$KEEP_DAYS"

say "Getting the newest version from GitHub ..."
git fetch --quiet origin main
if ! git merge --ff-only --quiet origin/main; then
  say "The server's copy can't move forward to GitHub's main (it has its own commits). Nothing deployed."
  exit 1
fi
after=$(git rev-parse HEAD)
if [ "$before" = "$after" ]; then
  say "Already at $(git log -1 --format='%h %s'). Rebuilding anyway."
else
  say "Updating $(git rev-parse --short "$before") -> $(git log -1 --format='%h %s')"
fi

say "Building and restarting ..."
if rebuild && healthy; then
  docker image prune -f >/dev/null || true
  say "Deployed $(git rev-parse --short HEAD). https://$HEALTH_HOST is up."
  exit 0
fi

say "The new version did not answer at https://$HEALTH_HOST/healthz. Recent logs:"
docker compose logs --tail 40 owntube || true

if [ "$before" = "$after" ]; then
  say "There was no older version to go back to. Owntube may be down: check docker ps and the Caddy logs."
  exit 1
fi

say "Going back to $(git rev-parse --short "$before") ..."
git reset --hard --quiet "$before"
if rebuild && healthy; then
  say "Rolled back: $(git log -1 --format='%h %s') is running again. The new version was NOT deployed."
else
  say "Rollback did not come up either. Owntube may be down: check docker ps, the logs above and the Caddy logs."
fi
# The next deploy (the next merge, or Run workflow) tries GitHub's main again.
exit 1
