# Checklist de integração

Ordem combinada: **primeiro o bot de vídeos com um grupo privado de teste e um único vídeo real**.
Drive, agenda, Stars e os demais bots só depois.

## 0. Antes de tudo (aprovações suas)
- [ ] Escolher onde hospedar (ver limites no README: cron do plano gratuito e uso comercial).
- [ ] Decidir se este projeto substitui ou fica ao lado do painel em `chatgpt.site`.
      Para incorporar no painel atual, preciso do código dele ou acesso ao ambiente.
- [ ] Criar banco PostgreSQL gratuito e anotar a `DATABASE_URL` (direto no provedor).

## 1. Painel no ar (homologação)
- [ ] Deploy da pasta `central-bots/` com as variáveis de `.env.example`, `TELEGRAM_LIVE_ACTIONS=false`.
- [ ] `prisma migrate deploy` executado.
- [ ] `/primeiro-acesso` → conta do proprietário criada → apagar `SETUP_CODE`.
- [ ] No iPhone: login, "mostrar senha", logout; abrir um link do painel numa aba anônima → cai no login.
- [ ] Configurar ao menos um canal de recuperação (`RESEND_API_KEY` + `RESET_EMAIL_FROM` ou `OWNER_TELEGRAM_ID`).
- [ ] Agendador externo chamando `/api/cron/tick` a cada 5 min com o `CRON_SECRET`.

## 2. Bot de vídeos + grupo privado de teste (sem enviar nada)
- [ ] Criar o bot no @BotFather (de preferência no servidor de **teste** do Telegram).
- [ ] Painel → Bots → Novo bot (Vídeos VIP, ambiente Teste) → colar token (fica cifrado).
- [ ] Criar grupo privado de teste, adicionar o bot como administrador.
- [ ] Painel → destino **Teste** com o ID do grupo → Autorizar → **Verificar**.
      Confere: bot no grupo, pode enviar; nenhum envio é feito.
- [ ] Para o grupo VIP (depois): administrador com "convidar via link" e "banir/restringir"; grupo sem @username público.

## 3. Um único vídeo real
- [ ] Importar a lista com 1 vídeo (Drive, ou lista de teste apontando para o arquivo).
- [ ] Ligar `TELEGRAM_LIVE_ACTIONS=true` **temporariamente** (requer Drive para baixar o arquivo).
- [ ] Vídeos → "Validar com 1 vídeo real" → conferir no grupo de teste.
- [ ] Voltar `TELEGRAM_LIVE_ACTIONS=false` até a próxima etapa.

## 4. Drive
- [ ] Criar conta de serviço no Google Cloud (gratuito), ativar Drive API, gerar chave JSON.
- [ ] `GOOGLE_SERVICE_ACCOUNT_EMAIL` e `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY` no provedor.
- [ ] Compartilhar **só a pasta autorizada** com o e-mail da conta de serviço (leitor).
- [ ] Marcar vídeos com `#uso-comercial` na descrição (ou declarar na aprovação do lote).
- [ ] Importar, conferir a prévia (inválidos/duplicados), aprovar.

## 5. Agenda (VIP 12h/19h)
- [ ] Destinos **Prévia grátis** e **Grupo VIP** cadastrados, autorizados e verificados.
- [ ] Conferir em Vídeos: próxima postagem e fila nos horários certos.
- [ ] Ligar envios reais e acompanhar os primeiros horários (Histórico / Precisa de revisão).

## 6. Passe VIP em Stars
- [ ] Testar primeiro no servidor de teste do Telegram (Stars de teste).
- [ ] Definir o preço em Stars no painel (fica em branco até você decidir).
- [ ] Ativar webhook do bot (Bots → Ativar webhook).
- [ ] Rodar o roteiro: comprar, pagamento confirmado, convite, pedido de entrada de outra conta (negado),
      renovação antes do fim, vencimento, reembolso.
- [ ] Texto de `/suporte` e termos revisados.

## 7. Afiliados
- [ ] Bot e canal próprios; domínios autorizados; destino **Canal de afiliados** autorizado e verificado.
- [ ] Importar links de teste, revisar, aprovar com horário. Links reais só com sua aprovação.

## 8. Consultas
- [ ] Fica desligado até haver fonte oficial aprovada (CNPJ) e autenticação do titular aprovada.
