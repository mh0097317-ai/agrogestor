# Publicar em homologação: Vercel + Neon (dá para fazer pelo iPhone)

Objetivo desta etapa: painel no ar, **sua conta criada** e **nenhum envio real**
(`TELEGRAM_LIVE_ACTIONS=false`). Os nomes dos menus podem mudar um pouco entre versões
da Vercel e do Neon. Nenhum passo exige plano pago.

## 1. Gerar os segredos (no iPhone)

Você precisa de 3 valores aleatórios. Gere cada um em **Ajustes → Senhas → +**, deixando o iPhone
sugerir uma **senha forte**, e guarde os três no próprio app Senhas (item "Central de Bots — servidor").
Não envie esses valores por chat nem por e-mail.

| Variável | Como gerar | Observação |
|---|---|---|
| `APP_ENCRYPTION_KEY` | duas senhas fortes sugeridas, coladas uma após a outra (32+ caracteres) | **Nunca mude depois de salvar tokens de bot**: os tokens se perdem. |
| `CRON_SECRET` | uma senha forte (16+ caracteres) | Usado pelo agendador. |
| `SETUP_CODE` | uma senha forte (16+ caracteres) | Só para o primeiro acesso; apague depois. |

## 2. Projeto na Vercel

1. vercel.com → **Add New → Project** → importar `mh0097317-ai/agrogestor`.
2. **Root Directory: `central-bots`** (importante: o resto do repositório é o AgroGestor e não entra).
3. Framework: Next.js. **Build Command: `npm run vercel-build`** (gera o Prisma, aplica as
   migrações no banco e compila). Se o campo vier preenchido com outro comando, troque.
4. Antes de confirmar o deploy, crie o banco (passo 3) e as variáveis (passo 4). Se o primeiro deploy
   já tiver rodado e falhado por falta de banco, não tem problema: faça **Redeploy** depois.

### Qual branch publicar
O código está na branch `claude/central-bots-painel-privado-ludy44`, não na `main`.
- **Para login e verificação do bot** (etapas 1 e 2 do checklist): serve o deploy de *Preview* dessa branch.
  As variáveis precisam estar marcadas também para o ambiente **Preview**. A Vercel costuma proteger
  previews com o login dela, o que só acrescenta uma camada.
- **Para webhook, agendador e Stars** (etapas seguintes) será preciso um deploy de *Production*, porque
  o Telegram e o agendador precisam alcançar o endereço sem o login da Vercel. Isso exige decidir:
  juntar a branch à `main` ou definir esta branch como branch de produção do projeto
  (Settings → Git). Eu não faço essa troca sem você pedir.

## 3. Banco no Neon

Caminho mais simples, sem copiar senha de banco:
1. No projeto da Vercel → **Storage → Create Database → Neon** → plano **Free**.
2. Região: **São Paulo (AWS sa-east-1)**, se disponível; senão a mais próxima.
3. Conecte o banco ao projeto, marcando **Production** e **Preview**.
   A integração cria sozinha `DATABASE_URL` (com pool) e `DATABASE_URL_UNPOOLED` (direta), que são os nomes que o projeto usa.

Se preferir criar no site do Neon: copie a string **pooled** para `DATABASE_URL` e a **direct** para
`DATABASE_URL_UNPOOLED`, ambas terminando em `?sslmode=require`.

Depois, em Vercel → Settings → **Functions → Region**, escolha **São Paulo (gru1)**, perto do banco.

## 4. Variáveis de ambiente

Vercel → Settings → **Environment Variables** (marque Production e Preview):

| Nome | Valor |
|---|---|
| `OWNER_EMAIL` | seu e-mail de login |
| `APP_ENCRYPTION_KEY` | do passo 1 |
| `CRON_SECRET` | do passo 1 |
| `SETUP_CODE` | do passo 1 |
| `APP_URL` | o endereço do deploy, ex.: `https://central-bots-xxxx.vercel.app` |
| `TELEGRAM_LIVE_ACTIONS` | `false` |
| `CONSULTAS_CNPJ_ENABLED` | `false` |
| `CONSULTAS_TITULAR_ENABLED` | `false` |

Não precisa agora: `GOOGLE_SERVICE_ACCOUNT_*`, `RESEND_API_KEY`, `RESET_EMAIL_FROM`, `OWNER_TELEGRAM_ID`.
Depois de salvar, **Deployments → ⋯ → Redeploy**.

## 5. Primeiro acesso

1. Abra `APP_URL/primeiro-acesso` no iPhone.
2. Informe o `SETUP_CODE`, o mesmo e-mail de `OWNER_EMAIL` e a senha do painel
   (12+ caracteres, letras e números; guarde no app Senhas).
3. Entre em `APP_URL/login`.
4. **Apague a variável `SETUP_CODE`** na Vercel e faça Redeploy. A página `/primeiro-acesso` já se
   desativa quando a conta existe; apagar o código é a segunda trava.

## 6. Conferência no iPhone (aceite)

- [ ] Login abre o painel com os 3 cartões (todos "Não conectado"/"Desligado", porque ainda não há bots).
- [ ] "Mostrar senha" funciona; senha errada mostra erro.
- [ ] Sair → abrir `APP_URL/videos` numa **aba privada** → cai no login.
- [ ] `APP_URL/api/painel/status` numa aba privada responde "não autenticado".
- [ ] Faixa verde "Modo seguro ligado" aparece no início.

**Recuperação de senha ainda não funciona** nesse ponto: nenhum canal (e-mail ou Telegram) está
configurado. A tela avisa isso. Até configurar um canal, guarde bem a senha.

## 7. Agendador (desligado na homologação)

O `vercel.json` **não** registra execuções agendadas: nada roda sozinho. A rota
`APP_URL/api/cron/tick` responde 401 enquanto `CRON_SECRET` não existir (não cadastre na homologação).
Quando decidir ligar a agenda: cadastre `CRON_SECRET` (16+ caracteres) e use um agendador externo
gratuito chamando a URL a cada 5 minutos com `Authorization: Bearer <CRON_SECRET>`
(ex.: cron-job.org). Rodar várias vezes não duplica nada.

## 7b. Envio único de validação (1 vídeo, 1 grupo de teste)

Serve para ver um vídeo real chegando, sem ligar mais nada.
1. Crie um grupo **privado** no Telegram (sem @username), adicione o bot como administrador.
2. Painel → Bots → bot de vídeos: cadastre o token, cadastre o grupo como **TESTE**, autorize e toque
   em **Verificar** (só leitura; precisa ficar "privado ✓").
3. Vercel → Settings → Environment Variables (Preview): `OWNER_TELEGRAM_ID` = seu ID numérico do
   Telegram e `TELEGRAM_SINGLE_TEST_SEND` = `true`. Redeploy.
4. No Telegram, mande um MP4 ao bot no privado. Painel → Vídeos → "Buscar vídeos que eu mandei ao bot"
   (só lê). Escolha o vídeo, marque a confirmação e toque em "Enviar o vídeo único".
5. Volte `TELEGRAM_SINGLE_TEST_SEND` para `false` e faça redeploy.

`TELEGRAM_LIVE_ACTIONS` continua `false` o tempo todo: fila, cobrança, convites e avisos seguem
simulados. Cada grupo de teste aceita **um** envio real; se o resultado for incerto, confira no grupo
e não repita.

## 8. Antes de vender (decisão sua)

O plano gratuito da Vercel (Hobby) é para uso pessoal e não comercial. Com cobrança em Stars ativa,
confira os termos atuais da Vercel e, se for o caso, troque de plano ou de provedor. O banco no
Neon e o código não mudam.

## O que eu posso fazer por você

Com o conector da Vercel disponível nesta sessão, posso criar o projeto e as variáveis **que não são
segredo** (por exemplo `OWNER_EMAIL`, `TELEGRAM_LIVE_ACTIONS=false`, `APP_URL`) e acompanhar os logs
do build. Os 3 segredos do passo 1 você mesmo cola na Vercel. Só faço isso se você pedir.
