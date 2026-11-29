#!/usr/bin/env bash
set -euo pipefail
if curl -fsS http://127.0.0.1:8787/api/session >/dev/null 2>&1; then
  exit 0
fi
nohup npm --prefix .site-admin start > /tmp/harry-site-admin.log 2>&1 < /dev/null &
