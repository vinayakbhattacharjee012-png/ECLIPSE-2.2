#!/usr/bin/env bash
set -euo pipefail

# Eclipse 24/7 VPS Bootstrap Script (Ubuntu 22.04 / 24.04 on Oracle Cloud Always Free or Google Cloud e2-micro)
# Usage:
#   chmod +x deploy/setup-vps.sh
#   ./deploy/setup-vps.sh            # starts full web console + bot (eclipse-server)
#   ./deploy/setup-vps.sh --bot-only # starts headless Discord bot only (eclipse-bot-only)

MODE="eclipse-server"
if [[ "${1:-}" == "--bot-only" ]]; then
  MODE="eclipse-bot-only"
fi

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$APP_DIR"

echo "[1/5] Checking Node.js 22+..."
if ! command -v node >/dev/null 2>&1 || [[ "$(node -v | sed 's/^v//' | cut -d. -f1)" -lt 22 ]]; then
  echo "Installing Node.js 22 LTS..."
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi
node -v

echo "[2/5] Installing PM2 globally..."
if ! command -v pm2 >/dev/null 2>&1; then
  sudo npm install -g pm2
fi

echo "[3/5] Installing project dependencies..."
npm install

if [[ "$MODE" == "eclipse-server" ]]; then
  echo "[4/5] Building web console (dist/)..."
  npm run build
else
  echo "[4/5] Headless bot-only mode — skipping frontend build."
fi

if [[ ! -f .env ]]; then
  cp .env.example .env
  echo ""
  echo "Created .env from .env.example."
  echo "Edit .env now and fill in DISCORD_TOKEN, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, and ECLIPSE_ADMIN_SECRET:"
  echo "  nano $APP_DIR/.env"
  echo "Then re-run: $0 ${1:-}"
  exit 0
fi

echo "[5/5] Starting $MODE with PM2..."
pm2 startOrReload deploy/ecosystem.config.cjs --only "$MODE" --update-env
pm2 save

echo ""
echo "Eclipse is running 24/7 under PM2 ($MODE)."
echo "Enable auto-start on VM reboot by running the command printed by: pm2 startup"
echo "Check status & logs: pm2 status && pm2 logs $MODE --lines 30"
echo "Health check: curl http://127.0.0.1:3000/health"
