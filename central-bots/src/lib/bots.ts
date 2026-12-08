// Cadastro e controle de bots/destinos (cada bot com configuração própria).
import type { BotModule, DestinationKind, Prisma } from "@prisma/client";
import { prisma } from "./db";
import { audit } from "./audit";
import { encryptSecret, randomToken } from "./crypto";
import { act } from "./telegram/gate";
import { appUrl } from "./config";
import { decryptSecret } from "./crypto";

const TOKEN_RE = /^\d{5,}:[A-Za-z0-9_-]{30,}$/;

export async function createBot(module: BotModule, name: string, environment: "TEST" | "PRODUCTION" = "TEST") {
  const bot = await prisma.bot.create({ data: { module, name: name.trim().slice(0, 60), environment } });
  await audit("owner", "bot.create", bot.id, { module });
  return bot;
}

export async function setBotToken(botId: string, token: string) {
  const t = token.trim();
  if (!TOKEN_RE.test(t)) throw new Error("Token em formato inválido (esperado 123456:ABC…).");
  await prisma.bot.update({
    where: { id: botId },
    data: { tokenEncrypted: encryptSecret(t), webhookSecret: encryptSecret(randomToken(24)), status: "NOT_CONNECTED", username: null, telegramBotId: null, lastError: null },
  });
  await audit("owner", "bot.token.set", botId); // o token nunca vai para o log
}

// Troca o servidor do Telegram do bot (principal ou de testes). Não liga envio nenhum:
// envios reais continuam presos ao TELEGRAM_LIVE_ACTIONS. Zera a verificação anterior.
export async function setBotEnvironment(botId: string, environment: "TEST" | "PRODUCTION") {
  await prisma.bot.update({
    where: { id: botId },
    data: { environment, username: null, lastCheckAt: null, lastError: null, status: "NOT_CONNECTED" },
  });
  await prisma.destination.updateMany({ where: { botId }, data: { verifiedAt: null } });
  await audit("owner", "bot.environment", botId, { environment });
}

export async function setBotPaused(botId: string, paused: boolean) {
  const bot = await prisma.bot.findUniqueOrThrow({ where: { id: botId } });
  await prisma.bot.update({
    where: { id: botId },
    data: { paused, status: paused ? "PAUSED" : bot.lastCheckAt && !bot.lastError ? "CONNECTED" : bot.tokenEncrypted ? "ERROR" : "NOT_CONNECTED" },
  });
  await audit("owner", paused ? "bot.pause" : "bot.resume", botId);
}

export async function addDestination(botId: string, kind: DestinationKind, chatId: string) {
  const c = chatId.trim();
  if (!/^(-?\d{5,}|@[A-Za-z0-9_]{5,})$/.test(c)) throw new Error("Use o ID numérico do chat (ex.: -1001234567890) ou @canal.");
  const bot = await prisma.bot.findUniqueOrThrow({ where: { id: botId } });
  const allowedKinds: Record<BotModule, DestinationKind[]> = { VIDEOS: ["TEST", "FREE", "VIP"], AFILIADOS: ["TEST", "AFFILIATE"], CONSULTAS: ["TEST"] };
  if (!allowedKinds[bot.module].includes(kind)) throw new Error("Tipo de destino não combina com o módulo do bot.");
  const d = await prisma.destination.create({ data: { botId, kind, chatId: c } });
  await audit("owner", "destination.add", d.id, { kind });
  return d;
}

export async function setDestinationAuthorized(id: string, authorized: boolean) {
  const d = await prisma.destination.update({ where: { id }, data: { authorized } });
  await audit("owner", authorized ? "destination.authorize" : "destination.unauthorize", id);
  return d;
}

export async function removeDestination(id: string) {
  const posts = await prisma.scheduledPost.count({ where: { destinationId: id, status: { not: "QUEUED" } } });
  if (posts) throw new Error("Destino com histórico de envios: desautorize em vez de remover.");
  await prisma.destination.delete({ where: { id } });
}

export async function updateVideoSettings(botId: string, patch: { slots?: string[] }) {
  const bot = await prisma.bot.findUniqueOrThrow({ where: { id: botId } });
  const cur = (bot.settings ?? {}) as Record<string, unknown>;
  if (patch.slots) {
    if (!patch.slots.length || patch.slots.some((s) => !/^([01]\d|2[0-3]):[0-5]\d$/.test(s))) throw new Error("Horários no formato HH:MM.");
  }
  await prisma.bot.update({ where: { id: botId }, data: { settings: { ...cur, ...patch } as Prisma.InputJsonValue } });
}

export async function setAllowedDomains(botId: string, text: string) {
  const domains = [...new Set(text.split(/[\s,]+/).map((d) => d.trim().toLowerCase().replace(/^www\./, "")).filter((d) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d)))];
  await prisma.$transaction([
    prisma.allowedDomain.deleteMany({ where: { botId } }),
    prisma.allowedDomain.createMany({ data: domains.map((domain) => ({ botId, domain })) }),
  ]);
  return domains;
}

// Liga o webhook (configuração; passa pela trava).
export async function enableWebhook(botId: string) {
  const bot = await prisma.bot.findUniqueOrThrow({ where: { id: botId } });
  if (!bot.webhookSecret) throw new Error("Configure o token primeiro.");
  return act(bot, "setWebhook", {
    url: `${appUrl()}/api/telegram/${bot.id}`,
    secret_token: decryptSecret(bot.webhookSecret),
    allowed_updates: ["message", "pre_checkout_query", "chat_join_request"],
    drop_pending_updates: false,
  });
}
