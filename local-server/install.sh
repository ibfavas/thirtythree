#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR=$(cd -- "$(dirname -- "$0")" && pwd -P)
REPO_ROOT=$(cd -- "$SCRIPT_DIR/.." && pwd -P)
UNIT_DIR="$HOME/.config/systemd/user"
music_dir=${THIRTYTHREE_MUSIC_DIR:-}
if (( $# == 2 )) && [[ $1 == --music-dir ]]; then
  music_dir=$2
elif (( $# == 1 )) && [[ $1 == --music-dir=* ]]; then
  music_dir=${1#*=}
elif (( $# )); then
  echo 'Usage: install.sh [--music-dir DIRECTORY]' >&2
  exit 1
fi
if [[ -n $music_dir ]]; then
  # Preserve trailing newlines long enough to reject them below.
  music_dir=$(cd -- "$music_dir" && pwd -P && printf '.')
  music_dir=${music_dir%$'\n.'}
fi
if [[ $music_dir == *[$'\r\n']* ]]; then
  echo 'The music directory path cannot contain line breaks.' >&2
  exit 1
fi

if ! command -v go >/dev/null; then
  echo "Install Go 1.22 or newer to build the ThirtyThree server." >&2
  exit 1
fi
if [[ "$REPO_ROOT" == *[$'\r\n"\\']* ]]; then
  echo "Move the checkout to a path without line breaks, double quotes or backslashes." >&2
  exit 1
fi

cd -- "$REPO_ROOT"
if [[ ! -f dist/index.html ]]; then
  if [[ ! -d node_modules ]]; then npm ci; fi
  npm run build
fi
go build -o "$SCRIPT_DIR/thirtythree-server" ./local-server

mkdir -p -- "$UNIT_DIR"
template=$(<"$SCRIPT_DIR/thirtythree.service")
# Escape systemd specifiers and quoted Environment values.
unit_root=${REPO_ROOT//%/%%}
music_dir=${music_dir//%/%%}
music_dir=${music_dir//\\/\\\\}
music_dir=${music_dir//\"/\\\"}
unit=${template//@REPO_ROOT@/"$unit_root"}
umask 077
printf '%s\n' "${unit/@MUSIC_DIR@/"$music_dir"}" > "$UNIT_DIR/thirtythree.service"
systemctl --user daemon-reload
systemctl --user enable thirtythree.service
systemctl --user restart thirtythree.service

printf 'ThirtyThree is available at http://127.0.0.1:3333\nCheck status with systemctl --user status thirtythree.service\n'
