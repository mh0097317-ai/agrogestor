# Relatório — Central de Bots, primeira versão

Branch: `claude/central-bots-painel-privado-ludy44` · pasta `central-bots/`.
Nada foi publicado, cobrado, enviado ou contratado. O painel de `chatgpt.site` não foi alterado.

## 1. O que funciona no painel

Testado localmente com servidor de produção (`next build && next start`) e PostgreSQL.

- **Login próprio** (e-mail + senha, mostrar senha, recuperação de acesso), sem senha padrão e
  sem cadastro público; só a conta do proprietário entra. Primeiro acesso por código de uso único.
- **Bloqueio sem login**: páginas redirecionam para `/login`; `/api/painel/*` responde 401;
  cookie inventado e cookie de sessão encerrada são recusados no servidor. Agendador e webhook
  exigem segredo próprio.
- **Tela inicial** com os 3 cartões (Vídeos VIP, Afiliados, Consultas) e estado real:
  não conectado, conectado, pausado, com erro (Consultas: desligado). Vídeos mostra próxima
  postagem, fila e últimos resultados.
- **Bots**: cadastro por módulo e ambiente (teste/produção), token cifrado, destinos, autorizar,
  **verificação de bot e grupo sem enviar mensagens**, pausar/retomar, horários, histórico de verificações.
- **Vídeos VIP**: importação com prévia, validação por arquivo, aprovação com declaração de uso
  comercial, 3 grátis fixos, fila VIP 12h/19h, lote novo nos horários livres, reordenar, pausar
  vídeo/lote/bot, revisão de envios incertos, histórico, envio único de validação.
- **Passe VIP**: preço configurável (vazio), pedidos, reembolso com confirmação, avisos com
  falha e reenvio, decisões de entrada no grupo.
- **Afiliados**: domínios autorizados, importação, revisão, conferência de preço, aprovação com horário, pausa.
- **Consultas**: tela explicando as duas áreas, desligadas.
- Layout escuro, azul nos botões principais, pensado para iPhone (menu inferior, campos de 16 px,
  área segura do notch) e com menu lateral no computador. Telas em `docs/telas/`.

Testes: **42 testes de regra** (`npm test`) + **14 verificações de navegador** em iPhone 14 emulado
(`tests/e2e/acesso.e2e.mjs`), todos passando.

## 2. O que foi simulado

- Toda ação no Telegram (envio de vídeo/mensagem, fatura, pré-checkout, convite, aprovar/negar
  entrada, remoção, reembolso, webhook) passa pela trava e fica **Simulado** enquanto
  `TELEGRAM_LIVE_ACTIONS` não for `true`.
- Telegram e Drive foram substituídos por versões falsas nos testes, para provar as regras com
  envio "real": horários, envio único após dois ciclos simultâneos e reinício, incerto sem
  repetição, 429, pagamentos pendente/duplicado/simultâneo/incorreto (valor, moeda, conta, pedido),
  convite encaminhado negado, renovação somando 30 dias, vencimento com reconferência,
  aviso 2 dias antes uma única vez, reembolso (inclusive de um entre dois pedidos), falha de aviso sem repetição.
- Os dados das telas são fictícios (`npm run demo:seed`).

## 3. O que ainda depende de acesso

- **Hospedagem e banco**: escolher provedor/plano (ver limite de uso comercial e de cron no README).
- **Painel atual (`chatgpt.site`)**: sem o código ou acesso, não dá para incorporar nem reaproveitar.
- **ZIP `Central_Bots_Piloto_V2.zip`**: não chegou a esta sessão. As regras foram implementadas a
  partir da missão; quando o ZIP estiver disponível, comparo fila, prévia VIP e testes de Stars.
- **Bot de vídeos + grupo de teste**: token e ID do grupo, cadastrados por você no painel.
- **Google Drive**: conta de serviço e pasta compartilhada.
- **Recuperação de acesso**: chave do Resend (e-mail) ou seu ID de Telegram.
- **Agendador externo** a cada 5 min.

## 4. O que falta antes de produção

- Validar com 1 vídeo real no grupo de teste (etapa 3 do checklist) e acompanhar os primeiros horários reais.
- Testar Stars no servidor de teste do Telegram com contas de teste; só então definir preço real.
- Confirmar tempo de função do provedor para vídeos perto de 50 MB (ou limitar o tamanho).
- Revisar textos ao cliente (/termos, /suporte, avisos) e política de reembolso.
- Fonte oficial e autenticação aprovadas antes de ligar qualquer consulta.
- Backups do banco e alerta quando houver itens em "Precisa de revisão".
- Opcional: segundo fator no login (ex.: código no Telegram) antes de abrir para mais gente.
