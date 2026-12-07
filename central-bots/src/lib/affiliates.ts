// Afiliados: bot e canal próprios. Nada é publicado sem aprovação; só domínios e canal autorizados.
import type { Prisma } from "@prisma/client";
import { prisma } from "./db";
import { audit } from "./audit";
import { act } from "./telegram/gate";
import { TelegramUncertainError } from "./telegram/api";
import { redact } from "./crypto";

export const AFFILIATE_LABEL = "🔗 Link de afiliado — posso receber comissão se você comprar por ele.";

export function normalizeUrl(raw: string): { url: URL; normalized: string; domain: string } | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:") return null;
  u.hash = "";
  for (const k of [...u.searchParams.keys()]) if (/^utm_/i.test(k)) u.searchParams.delete(k);
  u.searchParams.sort();
  const domain = u.hostname.toLowerCase().replace(/^www\./, "");
  return { url: u, normalized: `${domain}${u.pathname.replace(/\/$/, "")}?${u.searchParams}`, domain };
}

function domainAllowed(domain: string, allowed: string[]) {
  return allowed.some((a) => domain === a || domain.endsWith(`.${a}`));
}

// Linha: URL | título | preço opcional
export function parseLines(text: string) {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const [url, title, price] = l.split("|").map((p) => p?.trim());
      return { url: url ?? "", title: title || "", price: price || undefined };
    });
}

export async function importAffiliateLinks(botId: string, text: string) {
  const bot = await prisma.bot.findUniqueOrThrow({ where: { id: botId }, include: { allowedDomains: true, destinations: true } });
  if (bot.module !== "AFILIADOS") throw new Error("Este bot não é do módulo de afiliados.");
  const allowed = bot.allowedDomains.map((d) => d.domain);
  const channel = bot.destinations.find((d) => d.kind === "AFFILIATE" && d.authorized);
  const existing = new Set((await prisma.affiliateLink.findMany({ where: { botId }, select: { normalizedUrl: true } })).map((l) => l.normalizedUrl));
  const results: { line: string; status: string; issues: string[] }[] = [];
  for (const row of parseLines(text)) {
    const issues: string[] = [];
    const n = normalizeUrl(row.url);
    if (!n) {
      results.push({ line: row.url, status: "INVALID", issues: ["URL inválida (use https://)"] });
      continue;
    }
    if (!domainAllowed(n.domain, allowed)) issues.push(`Domínio ${n.domain} não autorizado`);
    if (!row.title) issues.push("Falta o título");
    const dup = existing.has(n.normalized);
    const status = dup ? "DUPLICATE" : issues.length ? "INVALID" : "PENDING_REVIEW";
    if (!dup) {
      existing.add(n.normalized);
      await prisma.affiliateLink.create({
        data: {
          botId,
          destinationId: channel?.id,
          url: n.url.toString(),
          normalizedUrl: n.normalized,
          domain: n.domain,
          title: row.title || "(sem título)",
          priceText: row.price,
          status,
          issues: issues as unknown as Prisma.InputJsonValue,
        },
      });
    }
    results.push({ line: row.url, status, issues: dup ? ["Link já cadastrado"] : issues });
  }
  await audit("owner", "affiliates.import", botId, { total: results.length });
  return results;
}

export function composeMessage(l: { title: string; url: string; priceText: string | null; priceConfirmedAt: Date | null }) {
  // Preço só aparece se foi confirmado; nunca "promessa" de preço.
  const price = l.priceText && l.priceConfirmedAt ? `\nPreço conferido em ${l.priceConfirmedAt.toLocaleDateString("pt-BR")}: ${l.priceText} (pode mudar)` : "";
  return `${l.title}${price}\n${l.url}\n\n${AFFILIATE_LABEL}`;
}

export async function approveLink(id: string, scheduledAt: Date | null, now = new Date()) {
  const l = await prisma.affiliateLink.findUniqueOrThrow({ where: { id } });
  if (!["PENDING_REVIEW", "PAUSED", "APPROVED"].includes(l.status)) throw new Error("Este link não pode ser aprovado.");
  if (!l.destinationId) throw new Error("Cadastre e autorize o canal de afiliados antes.");
  await prisma.affiliateLink.update({ where: { id }, data: { status: scheduledAt ? "SCHEDULED" : "APPROVED", approvedAt: now, scheduledAt } });
  await audit("owner", "affiliates.approve", id, { scheduledAt: scheduledAt?.toISOString() ?? null });
}

export async function confirmPrice(id: string, now = new Date()) {
  await prisma.affiliateLink.update({ where: { id }, data: { priceConfirmedAt: now } });
}

export async function setLinkPaused(id: string, paused: boolean) {
  const l = await prisma.affiliateLink.findUniqueOrThrow({ where: { id } });
  if (paused && !["SCHEDULED", "APPROVED"].includes(l.status)) throw new Error("Só links aprovados/agendados podem ser pausados.");
  if (!paused && l.status !== "PAUSED") throw new Error("Link não está pausado.");
  await prisma.affiliateLink.update({ where: { id }, data: { status: paused ? "PAUSED" : l.scheduledAt ? "SCHEDULED" : "APPROVED" } });
}

export async function processDueAffiliates(now = new Date()) {
  const due = await prisma.affiliateLink.findMany({
    where: { status: "SCHEDULED", scheduledAt: { lte: now }, approvedAt: { not: null } },
    include: { bot: { include: { allowedDomains: true } }, destination: true },
  });
  let n = 0;
  for (const l of due) {
    if (l.bot.paused || !l.destination?.authorized || l.destination.kind !== "AFFILIATE") continue;
    if (!domainAllowed(l.domain, l.bot.allowedDomains.map((d) => d.domain))) {
      await prisma.affiliateLink.update({ where: { id: l.id }, data: { status: "INVALID", issues: ["Domínio deixou de ser autorizado"] } });
      continue;
    }
    const claim = await prisma.affiliateLink.updateMany({ where: { id: l.id, status: "SCHEDULED" }, data: { status: "UNCERTAIN" } });
    if (claim.count !== 1) continue;
    try {
      const r = await act<{ message_id: number }>(l.bot, "sendMessage", { chat_id: l.destination.chatId, text: composeMessage(l) });
      await prisma.affiliateLink.update({
        where: { id: l.id },
        data: r.simulated ? { status: "SIMULATED", sentAt: now } : { status: "SENT", sentAt: now, messageId: String(r.result.message_id) },
      });
      n++;
    } catch (e) {
      await prisma.affiliateLink.update({
        where: { id: l.id },
        data: { status: e instanceof TelegramUncertainError ? "UNCERTAIN" : "FAILED", issues: [redact((e as Error).message)] },
      });
    }
  }
  return n;
}
