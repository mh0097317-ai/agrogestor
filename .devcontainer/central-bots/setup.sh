#!/usr/bin/env bash
# Roda uma vez, quando o Codespace é criado. Não envia nada para fora (só instala pacotes do npm).
set -euo pipefail
cd "$(dirname "$0")/../../central-bots"

DB_URL="${CB_DATABASE_URL:-postgresql://centralbots@db:5432/centralbots_homolog}"
if [ -n "${CODESPACE_NAME:-}" ]; then
  HOST="${CODESPACE_NAME}-3000.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-app.github.dev}"
else
  HOST="localhost:3000"
fi

if [ ! -f .env ]; then
  umask 077
  {
    echo "# Gerado no Codespace por .devcontainer/central-bots/setup.sh — NÃO vai para o Git."
    echo "DATABASE_URL=\"$DB_URL\""
    echo "DATABASE_URL_UNPOOLED=\"$DB_URL\""
    # Secret do Codespaces OWNER_EMAIL, se você cadastrou; senão, um e-mail fictício de teste.
    echo "OWNER_EMAIL=\"${OWNER_EMAIL:-dono@homolog.local}\""
    echo "APP_ENCRYPTION_KEY=\"$(openssl rand -base64 32)\""
    echo "SETUP_CODE=\"$(openssl rand -hex 12)\""
    echo "APP_URL=\"https://$HOST\""
    echo "SERVER_ACTIONS_ALLOWED_ORIGIN=\"$HOST\""
    echo "# Travas: tudo desligado na homologação."
    echo "TELEGRAM_LIVE_ACTIONS=\"false\""
    echo "TELEGRAM_SINGLE_TEST_SEND=\"false\""
    echo "CONSULTAS_CNPJ_ENABLED=\"false\""
    echo "CONSULTAS_TITULAR_ENABLED=\"false\""
    echo "# Sem CRON_SECRET (agenda desligada), sem tokens, sem Drive, sem e-mail."
  } > .env
fi

npm ci --no-audit --no-fund
set -a; . ./.env; set +a
for i in $(seq 1 30); do
  node -e "const u=new URL(process.env.DATABASE_URL);const c=new (require('net').Socket)();c.connect(Number(u.port||5432),u.hostname,()=>process.exit(0)).on('error',()=>process.exit(1))" 2>/dev/null && break
  sleep 1
done
npx prisma migrate deploy
npm run build
echo
echo "Pronto. O código de primeiro acesso está em central-bots/.env (linha SETUP_CODE)."
