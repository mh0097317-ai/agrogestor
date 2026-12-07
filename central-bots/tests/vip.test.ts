import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { createOrder, decideJoinRequest, handleSuccessfulPayment, queueExpiryReminders, refundOrder, removeExpired, setPrice, validatePreCheckout, flushOutbox, deliverPendingInvites } from "@/lib/vip/service";
import { tick } from "@/lib/cron";
import { fakeTelegram, makeVideoBot } from "./helpers";

const BUYER = 5550001n;
const OTHER = 5550002n;
const DAY = 24 * 3600e3;
const t0 = new Date("2026-12-07T15:00:00Z");

async function paidOrder(botId: string, user = BUYER, now = t0, chargeId = `ch-${Math.random()}`) {
  const order = await createOrder(botId, user, now);
  const r = await handleSuccessfulPayment(botId, user, { currency: "XTR", total_amount: order.amountStars, invoice_payload: order.payload, telegram_payment_charge_id: chargeId }, now);
  return { order, r, chargeId };
}

describe("Passe VIP em Stars", () => {
  it("sem preço configurado não cria pedido (nenhum valor predefinido)", async () => {
    const bot = await makeVideoBot();
    await expect(createOrder(bot.id, BUYER)).rejects.toThrow(/Preço/);
  });

  it("pedido único ligado à conta; pré-checkout e pendente não liberam acesso", async () => {
    const bot = await makeVideoBot();
    await setPrice(250);
    const order = await createOrder(bot.id, BUYER, t0);
    const pc = await validatePreCheckout(bot.id, { id: "q1", from: { id: Number(BUYER) }, currency: "XTR", total_amount: 250, invoice_payload: order.payload });
    expect(pc.ok).toBe(true);
    expect(await prisma.vipPass.count()).toBe(0);
    const wrong = await validatePreCheckout(bot.id, { id: "q2", from: { id: Number(OTHER) }, currency: "XTR", total_amount: 250, invoice_payload: order.payload });
    expect(wrong.ok).toBe(false);
    const j = await decideJoinRequest(bot.id, { chat: { id: -1001111111111 }, from: { id: Number(BUYER) } }, t0);
    expect(j.approved).toBe(false);
  });

  it("pagamento confirmado libera 30 dias; evento repetido não dá dias nem aviso extra", async () => {
    const bot = await makeVideoBot();
    await setPrice(250);
    const { order, r, chargeId } = await paidOrder(bot.id);
    expect(r.result).toBe("granted");
    const again = await handleSuccessfulPayment(bot.id, BUYER, { currency: "XTR", total_amount: 250, invoice_payload: order.payload, telegram_payment_charge_id: chargeId }, new Date(t0.getTime() + 1000));
    expect(again.result).toBe("duplicate");
    const pass = await prisma.vipPass.findUniqueOrThrow({ where: { telegramUserId: BUYER } });
    expect(pass.validUntil.getTime()).toBe(t0.getTime() + 30 * DAY);
    expect(await prisma.vipGrant.count()).toBe(1);
    expect(await prisma.outbox.count({ where: { kind: "paid" } })).toBe(1);
  });

  it("pagamentos simultâneos do mesmo evento geram um único crédito", async () => {
    const bot = await makeVideoBot();
    await setPrice(100);
    const order = await createOrder(bot.id, BUYER, t0);
    const sp = { currency: "XTR", total_amount: 100, invoice_payload: order.payload, telegram_payment_charge_id: "same-charge" };
    const rs = await Promise.all([1, 2, 3].map(() => handleSuccessfulPayment(bot.id, BUYER, sp, t0)));
    expect(rs.filter((r) => r.result === "granted")).toHaveLength(1);
    expect(await prisma.vipGrant.count()).toBe(1);
  });

  it("valor, moeda, conta ou pedido incorretos são recusados e vão para revisão", async () => {
    const bot = await makeVideoBot();
    await setPrice(250);
    const o1 = await createOrder(bot.id, BUYER, t0);
    expect((await handleSuccessfulPayment(bot.id, BUYER, { currency: "XTR", total_amount: 1, invoice_payload: o1.payload, telegram_payment_charge_id: "c1" }, t0)).result).toBe("rejected");
    const o2 = await createOrder(bot.id, BUYER, t0);
    expect((await handleSuccessfulPayment(bot.id, BUYER, { currency: "USD", total_amount: 250, invoice_payload: o2.payload, telegram_payment_charge_id: "c2" }, t0)).result).toBe("rejected");
    const o3 = await createOrder(bot.id, BUYER, t0);
    expect((await handleSuccessfulPayment(bot.id, OTHER, { currency: "XTR", total_amount: 250, invoice_payload: o3.payload, telegram_payment_charge_id: "c3" }, t0)).result).toBe("rejected");
    expect((await handleSuccessfulPayment(bot.id, BUYER, { currency: "XTR", total_amount: 250, invoice_payload: "vip:inventado", telegram_payment_charge_id: "c4" }, t0)).result).toBe("rejected");
    expect(await prisma.vipPass.count()).toBe(0);
    expect(await prisma.outbox.count({ where: { kind: "payment_review" } })).toBe(4);
  });

  it("convite com pedido de entrada: aprova só quem comprou, mesmo com link encaminhado", async () => {
    const bot = await makeVideoBot();
    await setPrice(250);
    const calls = fakeTelegram(true);
    const { order } = await paidOrder(bot.id);
    await deliverPendingInvites(t0);
    const inv = calls.find((c) => c.method === "createChatInviteLink")!;
    expect(inv.params.creates_join_request).toBe(true);
    const name = inv.params.name;
    expect(name).toBe(`vip-${order.id}`);
    const other = await decideJoinRequest(bot.id, { chat: { id: -1001111111111 }, from: { id: Number(OTHER) }, invite_link: { name } }, t0);
    expect(other.approved).toBe(false);
    const buyer = await decideJoinRequest(bot.id, { chat: { id: -1001111111111 }, from: { id: Number(BUYER) }, invite_link: { name } }, t0);
    expect(buyer.approved).toBe(true);
    expect(calls.filter((c) => c.method === "declineChatJoinRequest").map((c) => c.params.user_id)).toEqual([Number(OTHER)]);
    expect(calls.filter((c) => c.method === "approveChatJoinRequest").map((c) => c.params.user_id)).toEqual([Number(BUYER)]);
    // passe de outra pessoa com link do comprador também é negado
    await paidOrder(bot.id, OTHER, t0);
    const forwarded = await decideJoinRequest(bot.id, { chat: { id: -1001111111111 }, from: { id: Number(OTHER) }, invite_link: { name } }, t0);
    expect(forwarded.approved).toBe(false);
  });

  it("renovação antes do fim soma 30 dias; depois do fim começa novo passe", async () => {
    const bot = await makeVideoBot();
    await setPrice(250);
    await paidOrder(bot.id, BUYER, t0);
    const mid = new Date(t0.getTime() + 20 * DAY);
    const r = await paidOrder(bot.id, BUYER, mid);
    expect(r.r.result === "granted" && r.r.extended).toBe(true);
    let pass = await prisma.vipPass.findUniqueOrThrow({ where: { telegramUserId: BUYER } });
    expect(pass.validUntil.getTime()).toBe(t0.getTime() + 60 * DAY);
    const late = new Date(t0.getTime() + 75 * DAY);
    await removeExpired(late);
    await paidOrder(bot.id, BUYER, late);
    pass = await prisma.vipPass.findUniqueOrThrow({ where: { telegramUserId: BUYER } });
    expect(pass.validUntil.getTime()).toBe(late.getTime() + 30 * DAY);
    expect(pass.status).toBe("ACTIVE");
  });

  it("avisa 2 dias antes uma única vez e remove o vencido (sem remover quem renovou)", async () => {
    const bot = await makeVideoBot();
    await setPrice(250);
    const calls = fakeTelegram(true);
    await paidOrder(bot.id, BUYER, t0);
    await paidOrder(bot.id, OTHER, t0);
    const d28 = new Date(t0.getTime() + 28 * DAY + 3600e3);
    expect(await queueExpiryReminders(d28)).toBe(2);
    expect(await queueExpiryReminders(d28)).toBe(0);
    // OTHER renova no último dia
    await paidOrder(bot.id, OTHER, new Date(t0.getTime() + 29 * DAY));
    const d31 = new Date(t0.getTime() + 31 * DAY);
    await tick(d31);
    const bans = calls.filter((c) => c.method === "banChatMember").map((c) => c.params.user_id);
    expect(bans).toEqual([Number(BUYER)]);
    expect((await prisma.vipPass.findUniqueOrThrow({ where: { telegramUserId: BUYER } })).status).toBe("EXPIRED");
    expect((await prisma.vipPass.findUniqueOrThrow({ where: { telegramUserId: OTHER } })).status).toBe("ACTIVE");
    await tick(new Date(d31.getTime() + 60e3));
    expect(calls.filter((c) => c.method === "banChatMember")).toHaveLength(1);
    const reminders = calls.filter((c) => c.method === "sendMessage" && /vence em/.test(c.params.text));
    expect(reminders).toHaveLength(2);
  });

  it("vencido não entra mais pelo convite", async () => {
    const bot = await makeVideoBot();
    await setPrice(250);
    const { order } = await paidOrder(bot.id, BUYER, t0);
    const j = await decideJoinRequest(bot.id, { chat: { id: -1001111111111 }, from: { id: Number(BUYER) }, invite_link: { name: `vip-${order.id}` } }, new Date(t0.getTime() + 31 * DAY));
    expect(j.approved).toBe(false);
  });

  it("reembolso retira os dias, remove o acesso e é idempotente", async () => {
    const bot = await makeVideoBot();
    await setPrice(250);
    const calls = fakeTelegram(true);
    const { order } = await paidOrder(bot.id, BUYER, t0);
    const later = new Date(t0.getTime() + 2 * DAY);
    await refundOrder(order.id, later);
    expect((await refundOrder(order.id, later)).already).toBe(true);
    expect(calls.filter((c) => c.method === "refundStarPayment")).toHaveLength(1);
    const pass = await prisma.vipPass.findUniqueOrThrow({ where: { telegramUserId: BUYER } });
    expect(pass.status).toBe("REFUNDED");
    expect(calls.filter((c) => c.method === "banChatMember")).toHaveLength(1);
  });

  it("reembolso de um de dois pedidos mantém os dias do outro", async () => {
    const bot = await makeVideoBot();
    await setPrice(250);
    const a = await paidOrder(bot.id, BUYER, t0);
    await paidOrder(bot.id, BUYER, new Date(t0.getTime() + DAY));
    await refundOrder(a.order.id, new Date(t0.getTime() + 2 * DAY));
    const pass = await prisma.vipPass.findUniqueOrThrow({ where: { telegramUserId: BUYER } });
    expect(pass.status).toBe("ACTIVE");
    expect(pass.validUntil.getTime()).toBe(t0.getTime() + 30 * DAY);
  });

  it("falha de aviso fica registrada e não é repetida às cegas", async () => {
    const bot = await makeVideoBot();
    await setPrice(250);
    const { TelegramError } = await import("@/lib/telegram/api");
    const calls = fakeTelegram(true, {
      sendMessage: () => {
        throw new TelegramError(403, "Forbidden: bot was blocked by the user");
      },
    });
    await paidOrder(bot.id);
    const r1 = await flushOutbox(t0);
    const r2 = await flushOutbox(t0);
    expect(r1.failed).toBe(1);
    expect(r2.failed + r2.sent).toBe(0);
    expect(calls.filter((c) => c.method === "sendMessage")).toHaveLength(1);
    expect((await prisma.outbox.findFirst({ where: { kind: "paid" } }))?.status).toBe("FAILED");
  });

  it("nesta entrega: com a trava padrão, nenhuma cobrança, convite ou remoção real", async () => {
    const bot = await makeVideoBot();
    await setPrice(250);
    const calls = fakeTelegram(false);
    const { order } = await paidOrder(bot.id);
    await tick(new Date(t0.getTime() + 31 * DAY));
    await refundOrder(order.id).catch(() => undefined);
    expect(calls).toHaveLength(0);
  });
});
