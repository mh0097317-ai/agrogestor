#!/usr/bin/env bash
# Sobe o painel em segundo plano a cada início do Codespace. Log: /tmp/central-bots.log
set -euo pipefail
cd "$(dirname "$0")/../../central-bots"
[ -f .env ] || { echo "Falta central-bots/.env (o setup não terminou)."; exit 0; }
[ -d .next ] || { echo "Build ainda não existe (o setup não terminou)."; exit 0; }
pkill -f "next start" 2>/dev/null || true
set -a; . ./.env; set +a
nohup npx next start -p 3000 -H 0.0.0.0 > /tmp/central-bots.log 2>&1 &
echo "Painel iniciando na porta 3000 (privada). Log: /tmp/central-bots.log"
