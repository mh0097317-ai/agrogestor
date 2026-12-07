// Validação inicial: confere bot e destinos SEM enviar mensagens (só métodos de leitura).
import type { Destination, DestinationKind, Prisma } from "@prisma/client";
import { prisma } from "../db";
import { redact } from "../crypto";
import { readApi } from "./gate";
import { TelegramError, TelegramUncertainError } from "./api";

type ChatMember = {
  status: string;
  can_post_messages?: boolean;
  can_invite_users?: boolean;
  can_restrict_members?: boolean;
  can_pin_messages?: boolean;
  can_send_messages?: boolean;
  can_delete_messages?: boolean;
};

export type PermissionCheck = { key: string; label: string; ok: boolean; required: boolean };

export function requiredPermissions(kind: DestinationKind, chatType: string, m: ChatMember): PermissionCheck[] {
  const isAdmin = m.status === "administrator" || m.status === "creator";
  const isChannel = chatType === "channel";
  const canPost = isChannel ? isAdmin && m.can_post_messages !== false : ["administrator", "creator", "member"].includes(m.status) || (m.status === "restricted" && m.can_send_messages === true);
  const checks: PermissionCheck[] = [
    { key: "member", label: "Bot está no chat", ok: !["left", "kicked"].includes(m.status), required: true },
    { key: "post", label: isChannel ? "Publicar no canal" : "Enviar mensagens", ok: canPost, required: true },
  ];
  if (kind === "VIP") {
    checks.push(
      { key: "admin", label: "Bot é administrador", ok: isAdmin, required: true },
      { key: "invite", label: "Convidar via link (aprovar entradas)", ok: isAdmin && !!m.can_invite_users, required: true },
      { key: "restrict", label: "Remover membros vencidos", ok: isAdmin && !!m.can_restrict_members, required: true },
      { key: "private", label: "Chat é privado (sem @username público)", ok: true, required: false },
    );
  }
  if (kind === "FREE") {
    checks.push({ key: "pin", label: "Fixar mensagens (opcional)", ok: isAdmin && !!m.can_pin_messages, required: false });
  }
  return checks;
}

export type VerifyReport = {
  ok: boolean;
  bot?: { id: number; username: string; can_join_groups?: boolean };
  webhook?: { url: string; pending_update_count: number; last_error_message?: string };
  destinations: { id: string; kind: DestinationKind; chatId: string; title?: string; chatType?: string; ok: boolean; checks: PermissionCheck[]; error?: string; publicUsername?: string }[];
  error?: string;
};

function errText(e: unknown) {
  if (e instanceof TelegramError || e instanceof TelegramUncertainError) return e.message;
  return redact((e as Error).message ?? String(e));
}

export async function verifyBot(botId: string, now = new Date()): Promise<VerifyReport> {
  const bot = await prisma.bot.findUniqueOrThrow({ where: { id: botId }, include: { destinations: true } });
  const report: VerifyReport = { ok: false, destinations: [] };
  if (!bot.tokenEncrypted) {
    report.error = "Token do bot ainda não configurado.";
    await saveReport(botId, report, bot.paused, now);
    return report;
  }
  const api = readApi(bot);
  try {
    const me = await api.call<{ id: number; username: string; can_join_groups?: boolean }>("getMe");
    report.bot = { id: me.id, username: me.username, can_join_groups: me.can_join_groups };
    try {
      const wh = await api.call<{ url: string; pending_update_count: number; last_error_message?: string }>("getWebhookInfo");
      report.webhook = wh;
    } catch {
      /* informativo */
    }
    for (const d of bot.destinations) report.destinations.push(await verifyDestination(api, me.id, d));
    report.ok = report.destinations.filter((d) => d.ok).length > 0 && report.destinations.every((d) => d.ok);
    if (!bot.destinations.length) report.error = "Nenhum destino cadastrado ainda.";
  } catch (e) {
    report.error = errText(e);
  }
  await saveReport(botId, report, bot.paused, now);
  return report;
}

async function verifyDestination(api: ReturnType<typeof readApi>, botTelegramId: number, d: Destination) {
  try {
    const chat = await api.call<{ id: number; type: string; title?: string; username?: string }>("getChat", { chat_id: d.chatId });
    const member = await api.call<ChatMember>("getChatMember", { chat_id: d.chatId, user_id: botTelegramId });
    const checks = requiredPermissions(d.kind, chat.type, member);
    if (d.kind === "VIP" || d.kind === "TEST") {
      // Grupo de teste e grupo VIP precisam ser privados (sem @username público).
      const priv = checks.find((c) => c.key === "private");
      if (priv) {
        priv.ok = !chat.username;
        priv.required = true;
      } else checks.push({ key: "private", label: "Chat é privado (sem @username público)", ok: !chat.username, required: true });
    }
    const ok = checks.filter((c) => c.required).every((c) => c.ok);
    return { id: d.id, kind: d.kind, chatId: d.chatId, title: chat.title, chatType: chat.type, ok, checks, publicUsername: chat.username };
  } catch (e) {
    return { id: d.id, kind: d.kind, chatId: d.chatId, ok: false, checks: [], error: errText(e) };
  }
}

async function saveReport(botId: string, r: VerifyReport, paused: boolean, now: Date) {
  const ok = !!r.bot && r.ok;
  await prisma.$transaction([
    prisma.bot.update({
      where: { id: botId },
      data: {
        username: r.bot?.username,
        telegramBotId: r.bot ? String(r.bot.id) : undefined,
        lastCheckAt: now,
        lastError: ok ? null : r.error ?? r.destinations.find((d) => !d.ok)?.error ?? "Permissões insuficientes em algum destino.",
        status: !r.bot && r.error === "Token do bot ainda não configurado." ? "NOT_CONNECTED" : paused ? "PAUSED" : ok ? "CONNECTED" : "ERROR",
      },
    }),
    ...r.destinations.map((d) =>
      prisma.destination.update({
        where: { id: d.id },
        data: {
          title: d.title,
          chatType: d.chatType,
          permissions: d.checks as unknown as Prisma.InputJsonValue,
          verifiedAt: d.ok ? now : null,
          lastError: d.error ?? (d.ok ? null : "Permissões insuficientes"),
        },
      }),
    ),
    prisma.botCheck.create({
      data: { botId, ok, summary: ok ? "Bot e destinos conferidos" : r.error ?? "Verificação com pendências", detail: r as unknown as Prisma.InputJsonValue, createdAt: now },
    }),
  ]);
}
