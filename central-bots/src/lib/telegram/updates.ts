// Processa atualizações recebidas pelo webhook de um bot.
import { prisma } from "../db";
import { act } from "./gate";
import { answerPreCheckout, createOrder, decideJoinRequest, getPlan, handleRefundedPayment, handleSuccessfulPayment } from "../vip/service";
import { containsCpf } from "../consultas";
import { formatLocal } from "../videos/slots";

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
    await answerPreCheckout(botId, u.pre_checkout_query);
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
    await handleSuccessfulPayment(botId, BigInt(msg.from.id), msg.successful_payment, now);
    return "payment";
  }
  if (msg.refunded_payment) {
    await handleRefundedPayment(botId, msg.refunded_payment, now);
    return "refund";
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
  if (bot.module === "VIDEOS") {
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
      await reply(botId, msg.chat.id, "Olá! Comandos: /comprar (Passe VIP 30 dias), /status, /termos, /suporte.");
      return "start";
    }
  }
  return "ignored";
}
