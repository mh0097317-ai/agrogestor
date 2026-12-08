// Passe VIP: 30 dias, pagamento único em Telegram Stars (XTR), sem renovação automática.
// Regra de ouro: só o evento oficial successful_payment, validado, libera acesso.
import { Prisma } from "@prisma/client";
import { prisma } from "../db";
import { audit } from "../audit";
import { randomToken, redact } from "../crypto";
import { act } from "../telegram/gate";
import { formatLocal } from "../videos/slots";

const DAY_MS = 24 * 60 * 60 * 1000;
export const REMINDER_BEFORE_MS = 2 * DAY_MS;
export const INVITE_TTL_MS = 24 * 60 * 60 * 1000;

type BotRef = { id: string; tokenEncrypted: string | null; environment: "TEST" | "PRODUCTION" };

export async function getPlan() {
  return prisma.vipPlan.upsert({ where: { id: "default" }, update: {}, create: { id: "default" } });
}

export async function setPrice(priceStars: number | null) {
  if (priceStars !== null && (!Number.isInteger(priceStars) || priceStars < 1 || priceStars > 100000)) {
    throw new Error("Preço em Stars deve ser um número inteiro entre 1 e 100000.");
  }
  await getPlan();
  await prisma.vipPlan.update({ where: { id: "default" }, data: { priceStars } });
  await audit("owner", "vip.price", "default", { priceStars });
}

async function vipBot(botId: string) {
  const bot = await prisma.bot.findUniqueOrThrow({ where: { id: botId }, include: { destinations: true } });
  const vipDest = bot.destinations.find((d) => d.kind === "VIP" && d.authorized);
  return { bot, vipDest };
}

// ─────────── 1. Pedido ───────────

export async function createOrder(botId: string, telegramUserId: bigint, now = new Date()) {
  const plan = await getPlan();
  if (!plan.priceStars) throw new Error("Preço do passe ainda não configurado.");
  const { bot } = await vipBot(botId);
  const order = await prisma.vipOrder.create({
    data: {
      payload: `vip:${randomToken(12)}`,
      telegramUserId,
      botId,
      environment: bot.environment,
      amountStars: plan.priceStars,
      durationDays: plan.durationDays,
      createdAt: now,
    },
  });
  const invoice = await act(bot, "sendInvoice", {
    chat_id: Number(telegramUserId),
    title: plan.title,
    description: plan.description,
    payload: order.payload,
    currency: "XTR",
    prices: [{ label: plan.title, amount: order.amountStars }],
  });
  await audit("telegram", "vip.order.created", order.id, { simulated: invoice.simulated });
  return order;
}

// ─────────── 2. Pré-checkout (NÃO libera acesso) ───────────

export type PreCheckout = { id: string; from: { id: number }; currency: string; total_amount: number; invoice_payload: string };

export async function validatePreCheckout(botId: string, q: PreCheckout): Promise<{ ok: true } | { ok: false; error: string }> {
  const order = await prisma.vipOrder.findUnique({ where: { payload: q.invoice_payload } });
  if (!order || order.botId !== botId) return { ok: false, error: "Pedido não encontrado. Gere um novo com /comprar." };
  if (BigInt(q.from.id) !== order.telegramUserId) return { ok: false, error: "Este pedido pertence a outra conta." };
  if (q.currency !== "XTR" || q.total_amount !== order.amountStars) return { ok: false, error: "Valor do pedido não confere." };
  if (!["CREATED", "PRECHECKOUT_OK"].includes(order.status)) return { ok: false, error: "Pedido já utilizado. Gere um novo com /comprar." };
  await prisma.vipOrder.update({ where: { id: order.id }, data: { status: "PRECHECKOUT_OK" } });
  return { ok: true };
}

export async function answerPreCheckout(botId: string, q: PreCheckout) {
  const r = await validatePreCheckout(botId, q);
  const { bot } = await vipBot(botId);
  await act(bot, "answerPreCheckoutQuery", r.ok ? { pre_checkout_query_id: q.id, ok: true } : { pre_checkout_query_id: q.id, ok: false, error_message: r.error });
  return r;
}

// ─────────── 3. Pagamento confirmado (evento oficial) ───────────

export type SuccessfulPayment = {
  currency: string;
  total_amount: number;
  invoice_payload: string;
  telegram_payment_charge_id: string;
  provider_payment_charge_id?: string;
};

export type PaymentOutcome =
  | { result: "granted"; orderId: string; validUntil: Date; extended: boolean }
  | { result: "duplicate"; orderId?: string }
  | { result: "rejected"; reason: string; orderId?: string };

export async function handleSuccessfulPayment(botId: string, fromId: bigint, sp: SuccessfulPayment, now = new Date()): Promise<PaymentOutcome> {
  let outcome: PaymentOutcome;
  // Lido antes da transação: dentro dela, só o `tx` (uma conexão) é usado.
  const { vipDest } = await vipBot(botId);
  try {
    outcome = await prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"vip-user:" + fromId.toString()}))`;
        const byCharge = await tx.vipOrder.findUnique({ where: { telegramPaymentChargeId: sp.telegram_payment_charge_id } });
        if (byCharge) return { result: "duplicate", orderId: byCharge.id } as const;

        const order = await tx.vipOrder.findUnique({ where: { payload: sp.invoice_payload } });
        const reject = async (reason: string): Promise<PaymentOutcome> => {
          if (order && !["PAID", "REFUNDED"].includes(order.status)) {
            await tx.vipOrder.update({ where: { id: order.id }, data: { status: "REJECTED", rejectReason: reason } });
          }
          return { result: "rejected", reason, orderId: order?.id };
        };
        if (!order || order.botId !== botId) return reject("pedido inexistente para este bot");
        if (order.status === "PAID" || order.status === "REFUNDED") return { result: "duplicate", orderId: order.id } as const;
        if (order.telegramUserId !== fromId) return reject("conta diferente da do pedido");
        if (sp.currency !== "XTR") return reject(`moeda ${sp.currency} diferente de XTR`);
        if (sp.total_amount !== order.amountStars) return reject(`valor ${sp.total_amount} diferente de ${order.amountStars}`);
        if (!sp.telegram_payment_charge_id) return reject("sem identificador da cobrança");

        const pass = await tx.vipPass.findUnique({ where: { telegramUserId: fromId } });
        const extended = !!pass && pass.status === "ACTIVE" && pass.validUntil > now;
        const from = extended ? pass!.validUntil : now;
        const to = new Date(from.getTime() + order.durationDays * DAY_MS);

        await tx.vipOrder.update({
          where: { id: order.id },
          data: { status: "PAID", paidAt: now, telegramPaymentChargeId: sp.telegram_payment_charge_id, providerPaymentChargeId: sp.provider_payment_charge_id },
        });
        await tx.vipGrant.create({ data: { orderId: order.id, telegramUserId: fromId, days: order.durationDays, fromDate: from, toDate: to } });
        await tx.vipPass.upsert({
          where: { telegramUserId: fromId },
          create: { telegramUserId: fromId, botId, environment: order.environment, validUntil: to, status: "ACTIVE" },
          update: { validUntil: to, status: "ACTIVE", accessRemovedAt: null, botId },
        });
        const text = extended
          ? `✅ Pagamento confirmado! Seu Passe VIP foi estendido.\nVálido até ${formatLocal(to)} (horário de Brasília).\nSem renovação automática.`
          : `✅ Pagamento confirmado! Seu Passe VIP está ativo.\nVálido até ${formatLocal(to)} (horário de Brasília).\nSem renovação automática.`;
        await tx.outbox.create({ data: { dedupeKey: `paid:${order.id}`, botId, telegramUserId: fromId, kind: "paid", text } });
        if (vipDest && !(extended && pass?.joinedAt && !pass.accessRemovedAt)) {
          await tx.inviteLink.create({
            data: { telegramUserId: fromId, orderId: order.id, destinationId: vipDest.id, name: `vip-${order.id}`, expiresAt: new Date(now.getTime() + INVITE_TTL_MS) },
          });
        }
        return { result: "granted", orderId: order.id, validUntil: to, extended } as const;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  } catch (e) {
    // Corrida com outro processo gravando a mesma cobrança: tratar como duplicado.
    if (e instanceof Prisma.PrismaClientKnownRequestError && (e.code === "P2002" || e.code === "P2034")) return { result: "duplicate" };
    throw e;
  }
  await audit("telegram", `vip.payment.${outcome.result}`, outcome.orderId, outcome.result === "rejected" ? { reason: outcome.reason } : undefined);
  if (outcome.result === "rejected") {
    // Telegram cobrou mas o evento não confere: avisa o comprador e deixa para o suporte (reembolso manual).
    await prisma.outbox.upsert({
      where: { dedupeKey: `payment-review:${sp.telegram_payment_charge_id}` },
      update: {},
      create: {
        dedupeKey: `payment-review:${sp.telegram_payment_charge_id}`,
        botId,
        telegramUserId: fromId,
        kind: "payment_review",
        text: "Recebemos um pagamento que não confere com o seu pedido. Ele ficou em análise e o suporte vai resolver (reembolso, se for o caso). Use /suporte.",
      },
    });
  }
  return outcome;
}

// ─────────── 4. Convite e pedido de entrada ───────────

export async function deliverPendingInvites(now = new Date()) {
  const pending = await prisma.inviteLink.findMany({ where: { link: null, revokedAt: null, simulated: true, expiresAt: { gt: now } } });
  let created = 0;
  for (const inv of pending) {
    const dest = await prisma.destination.findUniqueOrThrow({ where: { id: inv.destinationId }, include: { bot: true } });
    try {
      const r = await act<{ invite_link: string }>(dest.bot, "createChatInviteLink", {
        chat_id: dest.chatId,
        name: inv.name,
        creates_join_request: true, // ninguém entra direto: cada pedido é conferido
        expire_date: Math.floor(inv.expiresAt.getTime() / 1000),
      });
      if (r.simulated) {
        // Modo seguro: registra o aviso com o convite marcado como simulado.
        await prisma.outbox.upsert({
          where: { dedupeKey: `invite:${inv.orderId}` },
          update: {},
          create: { dedupeKey: `invite:${inv.orderId}`, botId: dest.botId, telegramUserId: inv.telegramUserId, kind: "invite", text: `Seu convite para o grupo VIP: [convite simulado ${inv.name}]. Toque e peça para entrar; a aprovação é automática para a sua conta.` },
        });
        await prisma.inviteLink.update({ where: { id: inv.id }, data: { simulated: true, link: `simulado://${inv.name}` } });
      } else {
        await prisma.inviteLink.update({ where: { id: inv.id }, data: { link: r.result.invite_link, simulated: false } });
        await prisma.outbox.upsert({
          where: { dedupeKey: `invite:${inv.orderId}` },
          update: {},
          create: { dedupeKey: `invite:${inv.orderId}`, botId: dest.botId, telegramUserId: inv.telegramUserId, kind: "invite", text: `Seu convite para o grupo VIP (válido por 24 h):\n${r.result.invite_link}\nToque, peça para entrar e a aprovação é automática para a sua conta.` },
        });
      }
      created++;
    } catch (e) {
      await audit("cron", "vip.invite.error", inv.id, { error: redact((e as Error).message) });
    }
  }
  return created;
}

export type JoinRequest = { chat: { id: number }; from: { id: number }; invite_link?: { name?: string } };

export async function decideJoinRequest(botId: string, jr: JoinRequest, now = new Date()) {
  const userId = BigInt(jr.from.id);
  const { bot, vipDest } = await vipBot(botId);
  let approved = false;
  let reason = "";
  if (!vipDest || String(jr.chat.id) !== vipDest.chatId) reason = "chat não é o grupo VIP configurado";
  else {
    const pass = await prisma.vipPass.findUnique({ where: { telegramUserId: userId } });
    const inviteName = jr.invite_link?.name;
    const invite = inviteName ? await prisma.inviteLink.findFirst({ where: { name: inviteName } }) : null;
    if (!pass || pass.status !== "ACTIVE" || pass.validUntil <= now) reason = "conta sem passe ativo";
    else if (invite && invite.telegramUserId !== userId) reason = "convite pertence a outra conta (link encaminhado)";
    else {
      approved = true;
      reason = "passe ativo da própria conta";
    }
  }
  const r = await act(bot, approved ? "approveChatJoinRequest" : "declineChatJoinRequest", { chat_id: jr.chat.id, user_id: jr.from.id });
  await prisma.joinDecision.create({ data: { telegramUserId: userId, chatId: String(jr.chat.id), inviteName: jr.invite_link?.name, approved, reason, simulated: r.simulated } });
  if (approved) await prisma.vipPass.update({ where: { telegramUserId: userId }, data: { joinedAt: now } });
  return { approved, reason };
}

// ─────────── 5. Aviso de vencimento e remoção ───────────

export async function queueExpiryReminders(now = new Date()) {
  const soon = await prisma.vipPass.findMany({
    where: { status: "ACTIVE", validUntil: { gt: now, lte: new Date(now.getTime() + REMINDER_BEFORE_MS) } },
  });
  let n = 0;
  for (const p of soon) {
    const key = `reminder:${p.telegramUserId}:${p.validUntil.toISOString()}`;
    const r = await prisma.outbox.createMany({
      data: [{ dedupeKey: key, botId: p.botId, telegramUserId: p.telegramUserId, kind: "reminder", text: `⏰ Seu Passe VIP vence em ${formatLocal(p.validUntil)}. Se quiser continuar, use /comprar: os 30 dias são somados à validade atual.` }],
      skipDuplicates: true,
    });
    n += r.count;
  }
  return n;
}

export async function removeExpired(now = new Date()) {
  const expired = await prisma.vipPass.findMany({ where: { status: "ACTIVE", validUntil: { lte: now } } });
  let removed = 0;
  for (const p of expired) {
    // Pagamento em andamento (pré-checkout aceito há pouco): espera o próximo ciclo.
    const inFlight = await prisma.vipOrder.count({ where: { telegramUserId: p.telegramUserId, status: "PRECHECKOUT_OK", createdAt: { gte: new Date(now.getTime() - 30 * 60 * 1000) } } });
    if (inFlight) continue;
    const r = await removeAccessIfStillExpired(p.telegramUserId, now, "EXPIRED");
    if (r) removed++;
  }
  return removed;
}

async function removeAccessIfStillExpired(userId: bigint, now: Date, status: "EXPIRED" | "REFUNDED") {
  // Confere de novo dentro da trava: se renovou entretanto, não remove.
  const claimed = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"vip-user:" + userId.toString()}))`;
    const fresh = await tx.vipPass.findUnique({ where: { telegramUserId: userId } });
    if (!fresh || fresh.status !== "ACTIVE" || fresh.validUntil > now) return null;
    await tx.vipPass.update({ where: { telegramUserId: userId }, data: { status, accessRemovedAt: now } });
    await tx.outbox.createMany({
      data: [{
        dedupeKey: `ended:${userId}:${fresh.validUntil.toISOString()}`,
        botId: fresh.botId,
        telegramUserId: userId,
        kind: "ended",
        text: status === "REFUNDED" ? "Seu pagamento foi reembolsado e o acesso VIP foi encerrado." : "Seu Passe VIP venceu e o acesso ao grupo foi encerrado. Para voltar, use /comprar.",
      }],
      skipDuplicates: true,
    });
    return fresh;
  });
  if (!claimed) return false;
  const { bot, vipDest } = await vipBot(claimed.botId);
  if (vipDest) {
    try {
      await act(bot, "banChatMember", { chat_id: vipDest.chatId, user_id: Number(userId), until_date: Math.floor(now.getTime() / 1000) + 60 });
      await act(bot, "unbanChatMember", { chat_id: vipDest.chatId, user_id: Number(userId), only_if_banned: true });
    } catch (e) {
      await audit("cron", "vip.remove.error", userId.toString(), { error: redact((e as Error).message) });
    }
  }
  await audit("cron", status === "REFUNDED" ? "vip.refund.removed" : "vip.expired.removed", userId.toString());
  return true;
}

// ─────────── 6. Reembolso ───────────

export async function refundOrder(orderId: string, now = new Date(), opts: { fromTelegramEvent?: boolean } = {}) {
  const order = await prisma.vipOrder.findUniqueOrThrow({ where: { id: orderId }, include: { grant: true } });
  if (order.status === "REFUNDED") return { already: true };
  if (order.status !== "PAID" || !order.telegramPaymentChargeId) throw new Error("Só pedidos pagos podem ser reembolsados.");
  const bot = await prisma.bot.findUniqueOrThrow({ where: { id: order.botId } });
  if (!opts.fromTelegramEvent) {
    await act(bot, "refundStarPayment", { user_id: Number(order.telegramUserId), telegram_payment_charge_id: order.telegramPaymentChargeId });
  }
  const shouldRemove = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"vip-user:" + order.telegramUserId.toString()}))`;
    const o = await tx.vipOrder.findUniqueOrThrow({ where: { id: orderId } });
    if (o.status === "REFUNDED") return false;
    await tx.vipOrder.update({ where: { id: orderId }, data: { status: "REFUNDED", refundedAt: now } });
    const pass = await tx.vipPass.findUnique({ where: { telegramUserId: order.telegramUserId } });
    if (order.grant && !order.grant.reversedAt && pass) {
      await tx.vipGrant.update({ where: { id: order.grant.id }, data: { reversedAt: now } });
      const newUntil = new Date(pass.validUntil.getTime() - order.grant.days * DAY_MS);
      await tx.vipPass.update({ where: { telegramUserId: order.telegramUserId }, data: { validUntil: newUntil < now ? now : newUntil } });
      await tx.outbox.create({ data: { dedupeKey: `refund:${orderId}`, botId: order.botId, telegramUserId: order.telegramUserId, kind: "refund", text: "Reembolso processado. Os dias deste pedido foram retirados do seu passe." } });
      await tx.inviteLink.updateMany({ where: { orderId, revokedAt: null }, data: { revokedAt: now } });
      return newUntil <= now && pass.status === "ACTIVE";
    }
    return false;
  });
  if (shouldRemove) await removeAccessIfStillExpired(order.telegramUserId, now, "REFUNDED");
  await audit(opts.fromTelegramEvent ? "telegram" : "owner", "vip.refund", orderId);
  return { already: false };
}

export async function handleRefundedPayment(botId: string, rp: { telegram_payment_charge_id: string }, now = new Date()) {
  const order = await prisma.vipOrder.findUnique({ where: { telegramPaymentChargeId: rp.telegram_payment_charge_id } });
  if (!order || order.botId !== botId) return { found: false };
  await refundOrder(order.id, now, { fromTelegramEvent: true });
  return { found: true };
}

// ─────────── 7. Avisos (sem duplicar) ───────────

export async function flushOutbox(now = new Date(), limit = 50) {
  const items = await prisma.outbox.findMany({ where: { status: "PENDING" }, orderBy: { createdAt: "asc" }, take: limit });
  const out = { sent: 0, simulated: 0, failed: 0 };
  for (const item of items) {
    const claim = await prisma.outbox.updateMany({ where: { id: item.id, status: "PENDING" }, data: { attempts: { increment: 1 }, status: "FAILED", lastError: "em envio" } });
    if (claim.count !== 1) continue;
    const bot = await prisma.bot.findUniqueOrThrow({ where: { id: item.botId } });
    try {
      const r = await act(bot, "sendMessage", { chat_id: Number(item.telegramUserId), text: item.text });
      await prisma.outbox.update({ where: { id: item.id }, data: { status: r.simulated ? "SIMULATED" : "SENT", sentAt: now, lastError: null } });
      r.simulated ? out.simulated++ : out.sent++;
    } catch (e) {
      const { TelegramError } = await import("../telegram/api");
      const retry = e instanceof TelegramError && e.code === 429 && item.attempts < 4;
      await prisma.outbox.update({ where: { id: item.id }, data: { status: retry ? "PENDING" : "FAILED", lastError: redact((e as Error).message) } });
      if (!retry) out.failed++;
    }
  }
  return out;
}

export async function retryNotification(outboxId: string) {
  const item = await prisma.outbox.findUniqueOrThrow({ where: { id: outboxId } });
  if (item.status !== "FAILED") throw new Error("Só avisos com falha podem ser reenviados.");
  await prisma.outbox.update({ where: { id: outboxId }, data: { status: "PENDING", lastError: null } });
  await audit("owner", "vip.notification.retry", outboxId);
}
