// Processa atualizações recebidas pelo webhook de um bot.
import { prisma } from "../db";
import { act } from "./gate";
import { answerPreCheckout, createOrder, decideJoinRequest, getPlan, handleRefundedPayment, handleSuccessfulPayment } from "../vip/service";
import { containsCpf } from "../consultas";
import { formatLocal } from "../videos/slots";
import { deliverNextVideo } from "../videos/private";
import { ownerTelegramId, storeOwnerClip } from "../videos/single-test";
import { handleCnpjText, handleCreditPayment, handleCreditPreCheckout, handleCreditRefund, isCreditPayload, buyCredits, balanceText } from "../cnpj/service";

type Update = Record<string, any> & { update_id: number };

export async function handleUpdate(botId: string, update: Update, now = new Date()): Promise<string> {
  const already = await prisma.processedUpdate.findUnique({ where: { botId_updateId: { botId, updateId: BigInt(update.update_id) } } });
  if (already) return "duplicate";
  const kind = await dispatch(botId, update, now);
  await prisma.processedUpdate.createMany({ data: [{ botId, updateId: BigInt(update.update_id), kind }], skipDuplicates: true });
  return kind;
}

async function reply(botId: string, chatId: number, text: string) {
  const bot = await prisma.bot.findUniqueOrThrow({ where: { id: botId } });
  await act(bot, "sendMessage", { chat_id: chatId, text });
}

async function dispatch(botId: string, u: Update, now: Date): Promise<string> {
  const bot = await prisma.bot.findUniqueOrThrow({ where: { id: botId } });
  if (u.pre_checkout_query) {
    if (isCreditPayload(u.pre_checkout_query.invoice_payload)) await handleCreditPreCheckout(botId, u.pre_checkout_query);
    else await answerPreCheckout(botId, u.pre_checkout_query);
    return "pre_checkout";
  }
  if (u.chat_join_request) {
    if (bot.module !== "VIDEOS") return "ignored";
    await decideJoinRequest(botId, u.chat_join_request, now);
    return "join_request";
  }
  const msg = u.message;
  if (!msg) return "ignored";
  if (msg.successful_payment) {
    if (isCreditPayload(msg.successful_payment.invoice_payload)) await handleCreditPayment(botId, BigInt(msg.from.id), msg.successful_payment, now);
    else await handleSuccessfulPayment(botId, BigInt(msg.from.id), msg.successful_payment, now);
    return "payment";
  }
  if (msg.refunded_payment) {
    if (isCreditPayload(msg.refunded_payment.invoice_payload ?? "")) await handleCreditRefund(botId, msg.refunded_payment, now);
    else await handleRefundedPayment(botId, msg.refunded_payment, now);
    return "refund";
  }
  // Vídeo mandado pelo PROPRIETÁRIO no privado: vai para "recebidos" (o painel decide se entra na biblioteca).
  if (bot.module === "VIDEOS" && msg.chat?.type === "private" && (msg.video || msg.document) && String(msg.from?.id) === ownerTelegramId()) {
    const stored = await storeOwnerClip(botId, msg);
    await reply(botId, msg.chat.id, stored ? "Vídeo recebido. Adicione à biblioteca pelo painel." : "Esse vídeo já tinha sido recebido.");
    return "owner_clip";
  }
  // Só conversa privada iniciada pelo cliente; o bot nunca puxa assunto.
  if (msg.chat?.type !== "private" || typeof msg.text !== "string") return "ignored";
  const text: string = msg.text.trim();
  if (containsCpf(text)) {
    // Não guardamos nem processamos CPF pelo chat.
    await reply(botId, msg.chat.id, "Por segurança, não envie CPF por aqui. Esta conversa não faz consultas de dados pessoais.");
    return "cpf_blocked";
  }
  const cmd = text.split(/[\s@]/)[0].toLowerCase();
  if (bot.module === "CONSULTAS") {
    if (cmd === "/start" || cmd === "/ajuda") {
      await reply(botId, msg.chat.id, "Consulta de dados PÚBLICOS de empresas. Envie um CNPJ (só números ou com pontuação). Comandos: /saldo, /comprar, /termos. Não fazemos consulta de pessoas nem de CPF.");
      return "start";
    }
    if (cmd === "/saldo") {
      await reply(botId, msg.chat.id, await balanceText(botId, BigInt(msg.from.id)));
      return "balance";
    }
    if (cmd === "/comprar") {
      const r = await buyCredits(botId, BigInt(msg.from.id), now);
      if (!r.ok) await reply(botId, msg.chat.id, r.message);
      return r.ok ? "buy" : "buy_closed";
    }
    if (cmd === "/termos") {
      await reply(botId, msg.chat.id, "Dados cadastrais públicos de empresas (Receita Federal). Pagamento único em Stars por pacote de consultas, sem renovação automática. Consulta sem resultado não desconta crédito.");
      return "terms";
    }
    return handleCnpjText(botId, BigInt(msg.from.id), msg.chat.id, text, now);
  }
  if (bot.module === "VIDEOS") {
    if (cmd === "/video" || cmd === "/proximo") {
      const r = await deliverNextVideo(botId, BigInt(msg.from.id), msg.chat.id, now);
      const t: Record<string, string> = {
        needs_pass: "Você já viu os vídeos grátis. Para continuar, use /comprar (Passe 30 dias).",
        none_left: "Você já viu todos os vídeos disponíveis por enquanto. Novos em breve!",
        busy: "Já estou enviando um vídeo para você. Aguarde um instante.",
        failed: "Não consegui enviar agora. Tente /video de novo em alguns minutos.",
        uncertain: "O envio demorou. Se o vídeo não chegou, fale com /suporte.",
      };
      if (t[r.result]) await reply(botId, msg.chat.id, t[r.result]);
      return `video_${r.result}`;
    }
    if (cmd === "/comprar") {
      const plan = await getPlan();
      if (!plan.priceStars || bot.paused) {
        await reply(botId, msg.chat.id, "As vendas do Passe VIP ainda não estão abertas.");
        return "buy_closed";
      }
      await createOrder(botId, BigInt(msg.from.id), now);
      return "buy";
    }
    if (cmd === "/status") {
      const pass = await prisma.vipPass.findUnique({ where: { telegramUserId: BigInt(msg.from.id) } });
      await reply(
        botId,
        msg.chat.id,
        pass && pass.status === "ACTIVE" && pass.validUntil > now ? `Seu Passe VIP vale até ${formatLocal(pass.validUntil)}.` : "Você não tem Passe VIP ativo. Use /comprar.",
      );
      return "status";
    }
    if (cmd === "/suporte" || cmd === "/paysupport") {
      const plan = await getPlan();
      await reply(botId, msg.chat.id, plan.supportText);
      return "support";
    }
    if (cmd === "/termos") {
      await reply(botId, msg.chat.id, "Passe VIP: pagamento único em Stars, válido por 30 dias, sem renovação automática. Comprar de novo antes do fim soma 30 dias.");
      return "terms";
    }
    if (cmd === "/start") {
      await reply(botId, msg.chat.id, "Olá! Use /video para assistir. Os 3 primeiros são grátis; depois, /comprar (Passe 30 dias). Também: /status, /termos, /suporte.");
      return "start";
    }
  }
  return "ignored";
}
