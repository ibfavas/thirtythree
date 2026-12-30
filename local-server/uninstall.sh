#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR=$(cd -- "$(dirname -- "$0")" && pwd -P)
unit="$HOME/.config/systemd/user/thirtythree.service"

if [[ -f "$unit" ]]; then
  systemctl --user disable --now thirtythree.service
  rm -f -- "$unit"
fi
systemctl --user daemon-reload
rm -f -- "$SCRIPT_DIR/thirtythree-server"
echo "ThirtyThree local service removed."
