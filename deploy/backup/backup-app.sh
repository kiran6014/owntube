#!/usr/bin/env bash
# Daily snapshot of one app's data folder, with rotation.
#
#   backup-app <name> <data-folder> [days-to-keep]
#   backup-app owntube /srv/apps/owntube/data 14
#
# Makes /srv/backups/<name>/<YYYY-MM-DD>/ (a full copy you can browse) and
# keeps the newest <days-to-keep> (14 by default). Files that didn't change
# since the day before are hard links, so a 5 GB video is stored once, not 14
# times. /srv/backups/<name>/latest points to the newest snapshot.
# BACKUP_ROOT changes /srv/backups. Guide: docs/deploy-vps.md
set -euo pipefail

if [ $# -lt 2 ]; then
  echo "Usage: backup-app <name> <data-folder> [days-to-keep]" >&2
  exit 2
fi
name=$1
src=${2%/}
keep=${3:-14}
root="${BACKUP_ROOT:-/srv/backups}/$name"

if [ ! -d "$src" ]; then
  echo "$(date '+%F %T') $name: data folder $src not found" >&2
  exit 1
fi
case $keep in ''|*[!0-9]*|0) echo "days-to-keep must be a number above 0" >&2; exit 2 ;; esac

mkdir -p "$root"
today=$(date +%F)
dest="$root/$today"
work="$dest.partial"
rm -rf "$work"

link=()
if [ -L "$root/latest" ] && [ -d "$root/latest" ]; then
  link=(--link-dest="$(readlink -f "$root/latest")")
fi

rsync -a --delete "${link[@]}" "$src"/ "$work"/
rm -rf "$dest"
mv "$work" "$dest"
ln -sfn "$today" "$root/latest"

# Keep the newest $keep snapshots (names sort by date).
mapfile -t old < <(find "$root" -mindepth 1 -maxdepth 1 -type d -name '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' | sort | head -n "-$keep")
for d in "${old[@]}"; do rm -rf -- "$d"; done

echo "$(date '+%F %T') $name: saved $dest ($(du -sh "$dest" | cut -f1)), kept $(find "$root" -mindepth 1 -maxdepth 1 -type d -name '2*' | wc -l) snapshots"
