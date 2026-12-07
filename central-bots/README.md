# Central de Bots — painel privado

Painel na nuvem para administrar, pelo iPhone ou computador, os bots de Telegram de
**Vídeos VIP**, **Afiliados** e **Consultas**. Só o proprietário entra. Os clientes usam
apenas o Telegram.

> **Estado desta entrega:** homologação. Com `TELEGRAM_LIVE_ACTIONS` diferente de `true`
> (padrão), **nada** é enviado, cobrado, convidado, aprovado, removido ou reembolsado de
> verdade: tudo fica registrado como *simulado*. A verificação de bot e grupo usa só
> métodos de leitura e funciona com a trava ligada.

Telas: [`docs/telas/`](docs/telas) · Relatório: [`docs/RELATORIO.md`](docs/RELATORIO.md) ·
Checklist: [`docs/CHECKLIST-INTEGRACAO.md`](docs/CHECKLIST-INTEGRACAO.md)

## Arquitetura

| Peça | Escolha | Por quê |
|---|---|---|
| App | Next.js 16 (App Router, Server Actions) | painel + API + webhook num só deploy serverless |
| Banco | PostgreSQL (Prisma) | fila, pedidos e passes sobrevivem a reinícios; travas e chaves únicas no banco |
| Agendador | `GET/POST /api/cron/tick` com `Authorization: Bearer CRON_SECRET` | qualquer agendador externo serve; rodar duas vezes não duplica nada |
| Telegram | Bot API por HTTP, webhook `/api/telegram/<botId>` com `secret_token` próprio de cada bot | nada depende do seu PC |
| Drive | conta de serviço, escopo `drive.readonly` | lê só a pasta que você compartilhar com ela |

Nada roda no seu computador. Depois do deploy, tudo é feito pelo navegador.

### Segurança

- **Login próprio** (e-mail + senha, bcrypt custo 12). Sem senha padrão, sem cadastro público.
  Só o e-mail em `OWNER_EMAIL` entra; mudar essa variável derruba as sessões existentes.
- **Sessão**: cookie `httpOnly`, `secure`, `SameSite=Lax`, token aleatório de 256 bits; no banco
  só o SHA-256. Expira em 7 dias ou 24 h sem uso. "Sair" revoga no servidor.
- **Força bruta**: 5 erros por e-mail ou 20 por IP em 15 min bloqueiam o login.
- **Autorização no servidor**: toda página, Server Action e rota de dados chama
  `requireOwner()`/`currentOwner()` e confere a sessão no banco. O `proxy.ts` só faz o
  redirecionamento rápido; colar um link ou forjar um cookie não abre nada (testado).
- **Recuperação**: link de uso único, 30 min, por e-mail (Resend) e/ou Telegram do dono.
  Resposta sempre neutra. Trocar a senha derruba todas as sessões.
- **Segredos**: tokens de bot cifrados (AES-256-GCM, `APP_ENCRYPTION_KEY`) e nunca exibidos de
  volta; mensagens de erro passam por `redact()` antes de log/tela. `.env` fica fora do Git.
- **Trava de ações** (`TELEGRAM_LIVE_ACTIONS`): toda chamada que muda algo no Telegram passa por
  `src/lib/telegram/gate.ts`.

## Rodar localmente

Requisitos: Node 20.9+ e PostgreSQL.

```bash
cd central-bots
npm install
cp .env.example .env        # preencha DATABASE_URL, OWNER_EMAIL, APP_ENCRYPTION_KEY, CRON_SECRET
npx prisma migrate deploy
npm run owner:create        # pede a senha sem eco (mín. 12 caracteres, letras e números)
npm run demo:seed           # opcional: dados FICTÍCIOS para ver o painel
npm run dev                 # http://localhost:3000
```

Testes:

```bash
TEST_DATABASE_URL=postgresql://.../centralbots_test npx prisma migrate deploy   # banco só de teste
npm test                    # 39 testes de regra (auth, fila, VIP, afiliados, consultas, webhook)
BASE_URL=http://localhost:3000 OWNER_EMAIL=... E2E_PASSWORD=... node tests/e2e/acesso.e2e.mjs
```

O teste de navegador emula um iPhone 14, confere o bloqueio sem login e grava as telas em `docs/telas/`.

## Nuvem (sem habilitar plano pago)

Nada foi publicado nem contratado nesta entrega. Caminho sugerido, todo em planos gratuitos:

1. **Banco**: um projeto PostgreSQL gratuito (Neon ou Supabase). Copie a *connection string* para `DATABASE_URL`.
2. **App**: importar o repositório num provedor de Next.js (ex.: Vercel), com *Root Directory* = `central-bots`.
   Build: `npm run build`. Rodar `npx prisma migrate deploy` uma vez (ex.: comando de build `prisma migrate deploy && npm run build`).
3. **Variáveis**: as de `.env.example`, definidas no painel do provedor (dá para fazer pelo iPhone).
   Gere `APP_ENCRYPTION_KEY`, `CRON_SECRET` e `SETUP_CODE` como valores longos e aleatórios.
4. **Conta do proprietário**: abra `/primeiro-acesso`, informe o `SETUP_CODE`, o e-mail de `OWNER_EMAIL`
   e a senha. A página se desativa sozinha quando a conta existe. Depois, apague `SETUP_CODE`.
5. **Agendador** (posts às 12h/19h, avisos, vencimentos): chamar `/api/cron/tick` a cada 5 minutos com
   `Authorization: Bearer <CRON_SECRET>`.

### Limites que você precisa saber

- **Cron do Vercel Hobby** roda no máximo 1 vez por dia por tarefa e pode atrasar até 1 hora:
  não serve para 12h/19h em ponto. O `vercel.json` traz duas tarefas diárias só como reserva.
  Use um agendador externo gratuito a cada 5 min (cron-job.org, GitHub Actions `schedule`, ou
  `pg_cron` + `pg_net` no Supabase). O ciclo tolera atraso de até 30 min por horário
  (`graceMinutes`); passou disso, o vídeo vai para o próximo horário livre, sem rajada.
- **Plano Hobby do Vercel é para uso não comercial.** Como os bots cobram, confirme a regra do
  provedor antes de produção; pode ser preciso outro provedor ou plano. Nada foi habilitado.
- **Ambiente atual (`chatgpt.site`)**: o código do painel publicado não estava disponível aqui.
  Esta entrega é um projeto separado; nada foi sobrescrito. Para incorporar, veja o checklist.
- **Tempo de função**: o envio real baixa o vídeo do Drive e envia ao Telegram na mesma
  chamada (até 50 MB). Em planos com limite de 10–60 s, vídeos grandes podem estourar o tempo.
  Nesse caso o envio fica **Incerto** para revisão (nunca é repetido sozinho).

### Vídeos acima do limite do Telegram

A Bot API na nuvem aceita upload de até **50 MB** por arquivo. Na importação, arquivo maior é
marcado **Inválido — acima de 50 MB** e nunca entra na fila. Opções, por ordem de preferência:
1. comprimir (H.264/AAC, 720p) ou dividir em partes de até 50 MB e reimportar;
2. rodar um *Local Bot API Server* (limite de 2 GB), o que exige uma máquina sempre ligada (VM) — custo à parte, não habilitado;
3. publicar só um aviso com link — não recomendado para conteúdo VIP.

## Módulos

### Vídeos VIP
- Importação em lote de uma pasta do Drive (ou lista JSON de teste). **Nada é publicado na importação.**
- Verificação por arquivo: permissão de download, formato (MP4), tamanho (≤ 50 MB), tamanho
  desconhecido, duplicata (mesmo id ou mesmo checksum MD5), marca de uso comercial
  (`#uso-comercial` na descrição ou `appProperties.license=commercial`). Aprovar exige sua
  declaração de autorização comercial do lote.
- Os 3 primeiros aprovados viram a **prévia grátis fixa** (fora da cota). Do 4º em diante: grupo
  VIP, 2 por dia, **12:00 e 19:00 America/Sao_Paulo**. Lote novo ocupa os horários livres seguintes.
  Reordenar (↑↓), pausar vídeo, pausar lote, pausar bot.
- Envio com reserva atômica (`QUEUED → SENDING`), um registro por vídeo e destino. Resultado
  **Incerto** (timeout, rede, 5xx, processo interrompido) vai para revisão: "Chegou no grupo",
  "Não chegou: reagendar" ou "Descartar".
- "Validar com 1 vídeo real": um único envio para o destino de **TESTE**, sem repetição.

### Passe VIP (Telegram Stars)
- `/comprar` gera pedido único (`invoice_payload`) ligado ao ID da conta; preço configurável,
  **sem valor predefinido** (em branco = vendas fechadas).
- Pré-checkout confere pedido, conta, moeda e valor, mas **não libera** nada.
- Só `successful_payment` libera, após validar conta, pedido, moeda `XTR`, valor e
  `telegram_payment_charge_id` (único). Um crédito por pedido (`VipGrant.orderId` único) e trava por conta.
- No privado: validade + convite **com pedido de entrada**. A entrada só é aprovada para a conta
  que comprou, com passe ativo; link encaminhado é negado.
- Aviso 2 dias antes (uma vez por validade). Compra antes do fim soma 30 dias; depois, passe novo.
  Vencido é removido (ban + unban, sem banimento permanente) só depois de reconferir que não renovou.
- Reembolso: `refundStarPayment`, retira os dias daquele pedido e remove o acesso se zerar;
  também trata o evento `refunded_payment`. Pagamento que não confere vai para revisão do suporte.
- Comandos: `/start`, `/comprar`, `/status`, `/termos`, `/suporte` e `/paysupport` (exigido pelo Telegram para Stars).

### Afiliados
- Bot e canal próprios. Importação em lote (`URL | título | preço`), só `https`, só domínios
  autorizados, duplicatas detectadas (URL normalizada, sem `utm_`).
- Toda publicação leva a identificação "Link de afiliado". Preço só sai se você marcar que conferiu.
- Nada é publicado sem aprovação; só no canal definido; o bot não manda mensagem privada não solicitada.

### Consultas
- Desligado (`CONSULTAS_CNPJ_ENABLED`, `CONSULTAS_TITULAR_ENABLED`). CNPJ público e área do
  titular são separados; o titular só alcança os próprios registros (o id vem da sessão, nunca do pedido).
- Sem busca de CPF de terceiros. Mensagem com CPF no chat é recusada e não é guardada.
