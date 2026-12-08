# telegram-probe — Worker mínimo de teste de rede (Cloudflare Free)

Faz uma única chamada `getMe` com credencial **fictícia** e devolve o resultado em JSON.
Sem token real, sem segredos, sem envio, sem agenda, sem banco.

## Publicar pelo painel da Cloudflare (sem cartão)
1. dash.cloudflare.com → Workers & Pages → Create → **Start with Hello World** → nome `telegram-probe` → Deploy.
2. **Edit code**: apague tudo, cole o conteúdo de `worker.js`, **Deploy**.
3. Abra `https://telegram-probe.<seu-subdominio>.workers.dev/probe`.

**Passa** se vier `"passou": true`, `"http_status": 401` e `"telegram": {"ok": false, "error_code": 401, "description": "Unauthorized"}`.
**Não passa**: `erro_rede`, `resposta: não-JSON`, ou demora/timeout.

Depois do teste: Worker → Settings → **Delete** (ou mantenha; não guarda nada).
