// Bot de CNPJ (módulo CONSULTAS, bot separado no Telegram).
// - Só dados cadastrais PÚBLICOS de empresas. Não mostra sócios: nada de dados de pessoas.
// - Cada pessoa tem N consultas grátis (padrão 3); depois usa créditos comprados em Stars.
// - Consulta sem resultado não desconta. Tudo desligado sem CONSULTAS_CNPJ_ENABLED=true,
//   e mensagens/cobranças só saem de verdade com o Modo seguro desligado (act()).
import { Prisma } from "@prisma/client";
import { prisma } from "../db";
import { act } from "../telegram/gate";
import { audit } from "../audit";
import { randomToken, redact } from "../crypto";
import { consultasFlags } from "../config";
import { isValidCnpj, containsCpf } from "../consultas";

// ─── Fonte de dados (pública) ───
export type CompanyData = {
  cnpj: string;
  razaoSocial: string;
  nomeFantasia?: string | null;
  situacao?: string | null;
  abertura?: string | null;
  naturezaJuridica?: string | null;
  porte?: string | null;
  cnaePrincipal?: string | null;
  municipio?: string | null;
  uf?: string | null;
};
export type CnpjSource = (cnpj: string) => Promise<CompanyData | null>; // null = não encontrado

const brasilApi: CnpjSource = async (cnpj) => {
  const r = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${cnpj}`, { signal: AbortSignal.timeout(10_000) });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`Fonte de CNPJ indisponível (HTTP ${r.status}).`);
  const d = (await r.json()) as Record<string, unknown>;
  return {
    cnpj,
    razaoSocial: String(d.razao_social ?? ""),
    nomeFantasia: (d.nome_fantasia as string) || null,
    situacao: (d.descricao_situacao_cadastral as string) || null,
    abertura: (d.data_inicio_atividade as string) || null,
    naturezaJuridica: (d.natureza_juridica as string) || null,
    porte: (d.porte as string) || (d.descricao_porte as string) || null,
    cnaePrincipal: d.cnae_fiscal_descricao ? `${d.cnae_fiscal} — ${d.cnae_fiscal_descricao}` : null,
    municipio: (d.municipio as string) || null,
    uf: (d.uf as string) || null,
  };
};
let source: CnpjSource = brasilApi;
export function __setCnpjSource(s: CnpjSource | null) {
  source = s ?? brasilApi;
}

export function formatCnpj(c: string) {
  return c.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
}

export function companyText(d: CompanyData) {
  const l = [`🏢 ${d.razaoSocial || "(sem razão social)"}`, `CNPJ: ${formatCnpj(d.cnpj)}`];
  if (d.nomeFantasia) l.push(`Nome fantasia: ${d.nomeFantasia}`);
  if (d.situacao) l.push(`Situação: ${d.situacao}`);
  if (d.abertura) l.push(`Abertura: ${d.abertura.split("-").reverse().join("/")}`);
  if (d.naturezaJuridica) l.push(`Natureza jurídica: ${d.naturezaJuridica}`);
  if (d.porte) l.push(`Porte: ${d.porte}`);
  if (d.cnaePrincipal) l.push(`Atividade principal: ${d.cnaePrincipal}`);
  if (d.municipio || d.uf) l.push(`Município: ${[d.municipio, d.uf].filter(Boolean).join("/")}`);
  l.push("", "Fonte: dados públicos da Receita Federal.");
  return l.join("\n");
}

// ─── Plano e saldo ───
export async function getCreditPlan(botId: string) {
  const found = await prisma.creditPlan.findUnique({ where: { botId } });
  if (found) return found;
  try {
    return await prisma.creditPlan.create({ data: { botId } });
  } catch (e) {
    // Duas primeiras consultas ao mesmo tempo: a outra já criou o plano.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return prisma.creditPlan.findUniqueOrThrow({ where: { botId } });
    throw e;
  }
}

export async function setCreditPlan(botId: string, p: { priceStars: number | null; packSize: number; freeCount: number }) {
  if (p.priceStars !== null && (!Number.isInteger(p.priceStars) || p.priceStars < 1 || p.priceStars > 100000)) throw new Error("Preço em Stars: inteiro entre 1 e 100000.");
  if (!Number.isInteger(p.packSize) || p.packSize < 1 || p.packSize > 1000) throw new Error("Pacote: entre 1 e 1000 consultas.");
  if (!Number.isInteger(p.freeCount) || p.freeCount < 0 || p.freeCount > 50) throw new Error("Grátis: entre 0 e 50.");
  await getCreditPlan(botId);
  await prisma.creditPlan.update({ where: { botId }, data: p });
  await audit("owner", "cnpj.plan", botId, p);
}

export async function balanceText(botId: string, userId: bigint) {
  const plan = await getCreditPlan(botId);
  const b = await prisma.creditBalance.findUnique({ where: { botId_telegramUserId: { botId, telegramUserId: userId } } });
  const free = Math.max(0, plan.freeCount - (b?.freeUsed ?? 0));
  return `Consultas grátis restantes: ${free}\nCréditos: ${b?.credits ?? 0}`;
}

// ─── Consulta ───
export async function handleCnpjText(botId: string, userId: bigint, chatId: number, text: string, now = new Date()): Promise<string> {
  const bot = await prisma.bot.findUniqueOrThrow({ where: { id: botId } });
  const say = (t: string) => act(bot, "sendMessage", { chat_id: chatId, text: t });
  if (containsCpf(text)) {
    await say("Este bot não consulta CPF nem dados de pessoas. Envie um CNPJ de empresa.");
    return "cpf_blocked";
  }
  const digits = text.replace(/\D/g, "");
  if (digits.length !== 14) {
    await say("Envie um CNPJ com 14 números. Ex.: 00.000.000/0001-91");
    return "cnpj_help";
  }
  if (!isValidCnpj(digits)) {
    await say("CNPJ inválido (dígitos verificadores não conferem).");
    return "cnpj_invalid";
  }
  if (!consultasFlags().cnpj || bot.paused) {
    await say("As consultas ainda não estão abertas.");
    return "cnpj_closed";
  }
  const plan = await getCreditPlan(botId);

  // Reserva 1 consulta (grátis primeiro, depois crédito) sob trava por pessoa.
  const charge = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`cnpj:${botId}:${userId}`}))`;
    const b = await tx.creditBalance.upsert({ where: { botId_telegramUserId: { botId, telegramUserId: userId } }, update: {}, create: { botId, telegramUserId: userId } });
    if (b.freeUsed < plan.freeCount) {
      await tx.creditBalance.update({ where: { botId_telegramUserId: { botId, telegramUserId: userId } }, data: { freeUsed: { increment: 1 } } });
      return "FREE" as const;
    }
    if (b.credits > 0) {
      await tx.creditBalance.update({ where: { botId_telegramUserId: { botId, telegramUserId: userId } }, data: { credits: { decrement: 1 } } });
      return "CREDIT" as const;
    }
    return "NONE" as const;
  });
  if (charge === "NONE") {
    await say(`Você já usou as ${plan.freeCount} consultas grátis. Use /comprar para um pacote de ${plan.packSize} consultas.`);
    return "cnpj_needs_credit";
  }

  const giveBack = () =>
    prisma.creditBalance.update({
      where: { botId_telegramUserId: { botId, telegramUserId: userId } },
      data: charge === "FREE" ? { freeUsed: { decrement: 1 } } : { credits: { increment: 1 } },
    });
  let data: CompanyData | null;
  try {
    data = await source(digits);
  } catch (e) {
    await giveBack();
    await prisma.cnpjLookup.create({ data: { botId, telegramUserId: userId, cnpj: digits, charge: "NONE", ok: false, createdAt: now } });
    await say("A fonte de dados não respondeu agora. Nada foi descontado; tente de novo em alguns minutos.");
    await audit("telegram", "cnpj.source_error", botId, { error: redact((e as Error).message) });
    return "cnpj_source_error";
  }
  if (!data) {
    await giveBack();
    await prisma.cnpjLookup.create({ data: { botId, telegramUserId: userId, cnpj: digits, charge: "NONE", ok: false, createdAt: now } });
    await say("CNPJ não encontrado na base pública. Nada foi descontado.");
    return "cnpj_not_found";
  }
  await prisma.cnpjLookup.create({ data: { botId, telegramUserId: userId, cnpj: digits, charge, ok: true, createdAt: now } });
  await say(companyText(data));
  return charge === "FREE" ? "cnpj_free" : "cnpj_credit";
}

// ─── Compra de créditos (Stars) ───
export const isCreditPayload = (p: string | undefined) => typeof p === "string" && p.startsWith("cnpj:");

export async function buyCredits(botId: string, userId: bigint, now = new Date()): Promise<{ ok: true } | { ok: false; message: string }> {
  const bot = await prisma.bot.findUniqueOrThrow({ where: { id: botId } });
  const plan = await getCreditPlan(botId);
  if (!plan.priceStars || bot.paused || !consultasFlags().cnpj) return { ok: false, message: "A venda de consultas ainda não está aberta." };
  const order = await prisma.creditOrder.create({
    data: { payload: `cnpj:${randomToken(12)}`, botId, telegramUserId: userId, amountStars: plan.priceStars, packSize: plan.packSize, createdAt: now },
  });
  const r = await act(bot, "sendInvoice", {
    chat_id: Number(userId),
    title: plan.title,
    description: `${plan.packSize} consultas. ${plan.description}`,
    payload: order.payload,
    currency: "XTR",
    prices: [{ label: `${plan.packSize} consultas`, amount: order.amountStars }],
  });
  await audit("telegram", "cnpj.order.created", order.id, { simulated: r.simulated });
  return { ok: true };
}

type PreCheckout = { id: string; from: { id: number }; currency: string; total_amount: number; invoice_payload: string };
export async function handleCreditPreCheckout(botId: string, q: PreCheckout) {
  const bot = await prisma.bot.findUniqueOrThrow({ where: { id: botId } });
  const o = await prisma.creditOrder.findUnique({ where: { payload: q.invoice_payload } });
  const error =
    !o || o.botId !== botId ? "Pedido não encontrado." :
    o.status !== "CREATED" ? "Pedido já processado." :
    o.telegramUserId !== BigInt(q.from.id) ? "Pedido de outra conta." :
    q.currency !== "XTR" || q.total_amount !== o.amountStars ? "Valor diferente do pedido." : null;
  await act(bot, "answerPreCheckoutQuery", error ? { pre_checkout_query_id: q.id, ok: false, error_message: error } : { pre_checkout_query_id: q.id, ok: true });
}

type Paid = { currency: string; total_amount: number; invoice_payload: string; telegram_payment_charge_id: string };
export async function handleCreditPayment(botId: string, fromId: bigint, sp: Paid, now = new Date()) {
  const bot = await prisma.bot.findUniqueOrThrow({ where: { id: botId } });
  let outcome: "credited" | "duplicate" | "rejected";
  try {
    outcome = await prisma.$transaction(
      async (tx) => {
        const o = await tx.creditOrder.findUnique({ where: { payload: sp.invoice_payload } });
        if (!o || o.botId !== botId) return "rejected";
        if (o.telegramPaymentChargeId === sp.telegram_payment_charge_id) return "duplicate";
        if (o.status !== "CREATED" || o.telegramUserId !== fromId || sp.currency !== "XTR" || sp.total_amount !== o.amountStars) {
          await tx.creditOrder.update({ where: { id: o.id }, data: { rejectReason: "pagamento não confere com o pedido" } });
          return "rejected";
        }
        await tx.creditOrder.update({ where: { id: o.id }, data: { status: "PAID", paidAt: now, telegramPaymentChargeId: sp.telegram_payment_charge_id } });
        await tx.creditBalance.upsert({
          where: { botId_telegramUserId: { botId, telegramUserId: fromId } },
          update: { credits: { increment: o.packSize } },
          create: { botId, telegramUserId: fromId, credits: o.packSize },
        });
        return "credited";
      },
      { isolationLevel: "Serializable" },
    );
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && (e.code === "P2002" || e.code === "P2034")) outcome = "duplicate";
    else throw e;
  }
  await audit("telegram", `cnpj.payment.${outcome}`, sp.invoice_payload);
  if (outcome === "credited") await act(bot, "sendMessage", { chat_id: Number(fromId), text: `✅ Pagamento confirmado. ${await balanceText(botId, fromId)}` });
  return outcome;
}

export async function handleCreditRefund(botId: string, rp: { telegram_payment_charge_id: string; invoice_payload?: string }, now = new Date()) {
  const o = await prisma.creditOrder.findUnique({ where: { telegramPaymentChargeId: rp.telegram_payment_charge_id } });
  if (!o || o.botId !== botId || o.status !== "PAID") return "ignored";
  await prisma.$transaction(async (tx) => {
    await tx.creditOrder.update({ where: { id: o.id }, data: { status: "REFUNDED", refundedAt: now } });
    const b = await tx.creditBalance.findUnique({ where: { botId_telegramUserId: { botId, telegramUserId: o.telegramUserId } } });
    await tx.creditBalance.update({
      where: { botId_telegramUserId: { botId, telegramUserId: o.telegramUserId } },
      data: { credits: Math.max(0, (b?.credits ?? 0) - o.packSize) },
    });
  });
  await audit("telegram", "cnpj.refund", o.id);
  return "refunded";
}

export async function cnpjStats(botId: string) {
  const [plan, users, free, credit, orders] = await Promise.all([
    getCreditPlan(botId),
    prisma.creditBalance.count({ where: { botId } }),
    prisma.cnpjLookup.count({ where: { botId, charge: "FREE", ok: true } }),
    prisma.cnpjLookup.count({ where: { botId, charge: "CREDIT", ok: true } }),
    prisma.creditOrder.count({ where: { botId, status: "PAID" } }),
  ]);
  return { plan, users, free, credit, orders };
}
