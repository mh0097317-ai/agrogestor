# Homologação no GitHub Codespaces (pelo PC)

Branch: `claude/central-bots-codespaces-homolog`. Configuração: `.devcontainer/central-bots/`.

## O que o Codespace monta sozinho
- Contêiner do app (Node 22) + **PostgreSQL 16 só de teste** em outro contêiner, sem porta exposta.
  Nada de Neon. Apagou o Codespace, apagou o banco.
- `central-bots/.env` gerado **dentro** do Codespace (ignorado pelo Git): chave de criptografia e código
  de primeiro acesso aleatórios; e-mail do dono `dono@homolog.local` (ou o secret `OWNER_EMAIL`, se existir).
- Travas: `TELEGRAM_LIVE_ACTIONS=false`, `TELEGRAM_SINGLE_TEST_SEND=false`, Consultas desligado,
  **sem** `CRON_SECRET` (agenda responde 401), sem token de bot, sem webhook, sem Drive, sem e-mail.
- Painel na porta 3000, **privada** (padrão do Codespaces: só abre logado na sua conta GitHub).

## Passo a passo
1. **Cota (antes de tudo):** github.com → foto → Settings → *Billing and licensing* → Usage → Codespaces.
   Sem forma de pagamento cadastrada, o uso para quando a cota grátis acaba. Não cadastre cartão.
2. Opcional: Settings → Codespaces → *Default idle timeout* = 30 min (desliga sozinho parado).
3. No repositório: **Code → Codespaces → `…` → New with options…**
   - Branch: `claude/central-bots-codespaces-homolog`
   - Dev container configuration: **Central de Bots — homologação**
   - Machine type: **2-core** (gasta menos cota) → *Create codespace*.
4. Espere a instalação (5–10 min). No terminal aparece "Pronto…".
5. Código de primeiro acesso, no terminal: `grep SETUP_CODE central-bots/.env`
6. Aba **Ports** → porta 3000 "Painel (privado)": confira *Visibility = Private* e clique no globo
   (abre no navegador). Não mude para Public.
7. Em `/primeiro-acesso`: cole o código, e-mail `dono@homolog.local`, senha (12+ caracteres, letras e
   números) duas vezes. Depois disso a página some (404).

## Testes
| Teste | Como | Esperado |
|---|---|---|
| Login | `/login` com e-mail e senha | entra no painel com a faixa "Modo seguro ligado" |
| Senha errada | senha diferente | continua no login (5 erros bloqueiam por 15 min) |
| Logout | ícone de sair no topo | volta ao login |
| Bloqueio sem sessão | depois do logout, abra `/videos` e `/api/painel/status` | login e `401` |
| Rotas internas | `/api/cron/tick` | `401` |
| Aba anônima | abra o link numa janela anônima | **tela de login do GitHub** (a porta é privada) |

## Se o painel não abrir
Terminal: `bash .devcontainer/central-bots/start.sh` e veja `tail -n 50 /tmp/central-bots.log`.

## Ao terminar
github.com/codespaces → `…` → **Stop codespace** (para de gastar cota). Para descartar o banco: **Delete**.

## Bot de vídeos (@CentralVideosVIPMHBot) — só verificação, nada é enviado
1. Painel → **Bots** → cadastre: Módulo *Vídeos VIP*, Servidor do Telegram **Principal**.
   (Bot criado no @BotFather do app normal não existe no servidor de testes.)
2. Abra o bot → **Token do bot**: cole o token do @BotFather e salve. Ele é cifrado com a chave do
   Codespace e gravado só no banco de teste; não vai para Git, tela, log nem chat.
3. **Verificar (sem enviar nada)**: usa só getMe/getWebhookInfo/getChat/getChatMember. O aviso mostra
   "Telegram respondeu @…" e o topo da página passa a exibir o @ do bot.
4. Grupo de teste: crie um grupo **privado** (sem @), adicione o bot como **administrador** com
   permissão de *postar/enviar mensagens*. Em **Destinos**, cadastre o ID do grupo (-100…) como *Teste*,
   **Autorize** e **Verifique** de novo. Todas as permissões obrigatórias devem ficar verdes.

## Vídeos no privado, bot de CNPJ e OfertApp (tudo desligado por padrão)

**Vídeos no privado (formato b).** Cada pessoa manda `/video` (ou `/proximo`) no privado do bot de vídeos.
As 3 primeiras entregas são grátis; da 4ª em diante precisa do Passe VIP ativo (o mesmo do grupo, em Stars).
Os vídeos saem com `protect_content` (sem encaminhar/salvar). Com `TELEGRAM_LIVE_ACTIONS=false` toda entrega
fica **SIMULADA** e conta no limite — isso **não é teste real**.

Montar a biblioteca: mande o vídeo ao bot no privado (só a conta `OWNER_TELEGRAM_ID` é aceita), em **Vídeos →
Vídeos no privado do bot** toque *Buscar vídeos que eu mandei ao bot* e depois *Adicionar à biblioteca*.
Dá para reordenar e pausar.

**Bot de CNPJ (outro bot no Telegram).** Cadastre em Bots um bot do módulo **Consultas** (token próprio, separado
do de vídeos). A pessoa manda um CNPJ; recebe razão social, situação, abertura, atividade e município (fonte:
BrasilAPI/Receita). **Sócios não aparecem** e mensagens com CPF são recusadas. 3 consultas grátis por pessoa,
depois pacote de créditos em Stars (`/comprar`, `/saldo`). CNPJ não encontrado ou fonte fora do ar não desconta.
Configure preço/pacote/grátis em **Consultas**. Só funciona com `CONSULTAS_CNPJ_ENABLED=true` — mantenha `false`
até aprovar.

**OfertApp (afiliados).** O OfertApp continua cuidando dos afiliados. A Central mostra um cartão somente leitura em
**Afiliados** se `OFERTAPP_URL` (https) e `OFERTAPP_API_KEY` estiverem nos segredos do servidor. Ela só faz
`GET /health` e `GET /api/stats`; nada é publicado ou alterado no OfertApp.

## Receber mensagens sem webhook (porta privada)

Com a porta do painel privada, o Telegram não alcança o webhook. Para testar `/start`, `/video`, CNPJ etc.:
mande a mensagem ao bot no Telegram e, no painel, abra **Bots → (o bot) → Receber mensagens agora**.
Cada mensagem é tratada como se tivesse chegado pelo webhook (repetidas são ignoradas). Se o bot tiver webhook
ativo, o Telegram recusa: desligue o webhook na página do bot. Com `TELEGRAM_LIVE_ACTIONS=false`, as respostas
ficam só **simuladas** (aparecem no histórico, não chegam ao Telegram).
