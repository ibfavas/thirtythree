#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR=$(cd -- "$(dirname -- "$0")" && pwd -P)
REPO_ROOT=$(cd -- "$SCRIPT_DIR/.." && pwd -P)
UNIT_DIR="$HOME/.config/systemd/user"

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
# A literal percent sign in a systemd unit must be doubled.
unit_root=${REPO_ROOT//%/%%}
printf '%s\n' "${template//@REPO_ROOT@/"$unit_root"}" > "$UNIT_DIR/thirtythree.service"
systemctl --user daemon-reload
systemctl --user enable thirtythree.service
systemctl --user restart thirtythree.service

printf 'ThirtyThree is available at http://127.0.0.1:3333\nCheck status with systemctl --user status thirtythree.service\n'
