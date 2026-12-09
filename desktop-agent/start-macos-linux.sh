#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [ -f "${SCRIPT_DIR}/.env" ]; then
  set -a
  # shellcheck disable=SC1091
  source "${SCRIPT_DIR}/.env"
  set +a
fi

if [ -z "${RELAY_SECRET:-}" ]; then
  echo "[RingPilot Desktop] 请先复制 desktop-agent/.env.example 为 desktop-agent/.env 并设置 RELAY_SECRET"
  exit 1
fi

echo "[RingPilot Desktop] 正在启动电脑端三引擎适配守护进程 (Codex · Claude · Antigravity)..."
echo "[RingPilot Desktop] 本地控制台地址: http://127.0.0.1:${DESKTOP_UI_PORT:-8788}"
exec node "${SCRIPT_DIR}/agent.mjs"
