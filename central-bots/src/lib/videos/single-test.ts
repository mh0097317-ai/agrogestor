// Envio único de validação: 1 vídeo, mandado por você ao bot no privado, para 1 grupo de TESTE
// privado, autorizado e verificado. No máximo um envio real por grupo. Nada mais é liberado.
import { Prisma } from "@prisma/client";
import { prisma } from "../db";
import { audit } from "../audit";
import { redact } from "../crypto";
import { readApi, actSingleTestVideo } from "../telegram/gate";
import { TelegramUncertainError } from "../telegram/api";
import type { PermissionCheck } from "../telegram/verify";

export function ownerTelegramId(): string | null {
  const v = process.env.OWNER_TELEGRAM_ID?.trim();
  return v && /^\d{5,15}$/.test(v) ? v : null;
}

type Upd = { update_id: number; message?: { chat: { id: number; type: string }; from?: { id: number }; date: number; caption?: string; video?: Vid; document?: Vid } };
type Vid = { file_id: string; file_unique_id: string; duration?: number; file_size?: number; mime_type?: string };

// Lê (getUpdates) os vídeos que o PROPRIETÁRIO mandou ao bot no privado.
// Mensagens de outras pessoas são descartadas sem gravar nada. Não envia mensagem alguma.
export async function fetchOwnerClips(botId: string) {
  const owner = ownerTelegramId();
  if (!owner) throw new Error("Defina OWNER_TELEGRAM_ID (seu ID numérico do Telegram) na Vercel.");
  const bot = await prisma.bot.findUniqueOrThrow({ where: { id: botId } });
  if (bot.module !== "VIDEOS" || !bot.tokenEncrypted) throw new Error("Bot de vídeos sem token configurado.");
  const api = readApi(bot);
  const updates = await api.call<Upd[]>("getUpdates", { timeout: 0, limit: 100, allowed_updates: ["message"] });
  let added = 0;
  for (const u of updates) if (u.message && (await storeOwnerClip(botId, u.message))) added++;
  // Confirma a leitura para a fila do Telegram não crescer (continua sem enviar nada).
  if (updates.length) await api.call("getUpdates", { offset: updates[updates.length - 1].update_id + 1, timeout: 0, limit: 1 });
  return { read: updates.length, added };
}

// Guarda um vídeo que o PROPRIETÁRIO mandou ao bot no privado. Qualquer outra mensagem é ignorada
// sem gravar nada. Usado pela leitura (getUpdates) e pelo webhook.
export async function storeOwnerClip(botId: string, m: NonNullable<Upd["message"]>): Promise<boolean> {
  const owner = ownerTelegramId();
  const v = m.video ?? (m.document?.mime_type === "video/mp4" ? m.document : undefined);
  if (!owner || !v || m.chat.type !== "private" || String(m.from?.id) !== owner) return false;
  const r = await prisma.testClip.createMany({
    data: [{ botId, fileId: v.file_id, fileUniqueId: v.file_unique_id, durationSec: v.duration, sizeBytes: v.file_size, mimeType: v.mime_type, caption: m.caption?.slice(0, 200), receivedAt: new Date(m.date * 1000) }],
    skipDuplicates: true,
  });
  return r.count > 0;
}

export async function singleTestStatus(botId: string) {
  const bot = await prisma.bot.findUnique({ where: { id: botId }, include: { destinations: { where: { kind: "TEST" } } } });
  const dest = bot?.destinations.find((d) => d.authorized && d.verifiedAt) ?? null;
  const used = dest ? await prisma.testSend.findUnique({ where: { realSlot: dest.id } }) : null;
  const clips = await prisma.testClip.findMany({ where: { botId }, orderBy: { receivedAt: "desc" }, take: 10 });
  const history = await prisma.testSend.findMany({ where: { botId }, orderBy: { createdAt: "desc" }, take: 5 });
  return { dest, used, clips, history };
}

export async function sendSingleTestClip(clipId: string, opts: { confirm: boolean }, now = new Date()) {
  if (!opts.confirm) throw new Error("Marque a confirmação do envio único.");
  const clip = await prisma.testClip.findUniqueOrThrow({ where: { id: clipId } });
  const bot = await prisma.bot.findUniqueOrThrow({ where: { id: clip.botId }, include: { destinations: { where: { kind: "TEST" } } } });
  if (bot.module !== "VIDEOS") throw new Error("Só o bot de vídeos faz este envio.");
  if (bot.paused) throw new Error("Bot pausado.");
  const dest = bot.destinations.find((d) => d.authorized && d.verifiedAt);
  if (!dest) throw new Error("Cadastre, autorize e verifique um grupo de TESTE.");
  const checks = (dest.permissions as PermissionCheck[] | null) ?? [];
  const priv = checks.find((c) => c.key === "private");
  if (!priv?.ok) throw new Error("O grupo de teste precisa ser privado (sem @username). Verifique o bot de novo.");
  if (await prisma.testSend.findUnique({ where: { realSlot: dest.id } })) {
    throw new Error("O envio único para este grupo já foi usado. Confira o resultado no histórico.");
  }

  const r0 = await actSingleTestVideo(bot, { chat_id: dest.chatId, video: clip.fileId }).catch((e) => e as Error);
  if (!(r0 instanceof Error) && r0.simulated) {
    await prisma.testSend.create({ data: { botId: bot.id, destinationId: dest.id, clipId, simulated: true, status: "SIMULATED", createdAt: now } });
    await audit("owner", "videos.single_test.simulated", dest.id);
    return "simulado" as const;
  }
  // Envio real (ou tentativa): ocupa a vaga única, dê certo ou não. Nunca repete sozinho.
  const status = r0 instanceof Error ? (r0 instanceof TelegramUncertainError ? "UNCERTAIN" : "FAILED") : "SENT";
  try {
    await prisma.testSend.create({
      data: {
        botId: bot.id,
        destinationId: dest.id,
        clipId,
        simulated: false,
        realSlot: dest.id,
        status,
        messageId: r0 instanceof Error ? null : String(r0.result.message_id),
        error: r0 instanceof Error ? redact(r0.message) : null,
        createdAt: now,
      },
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new Error("Outro envio único foi registrado ao mesmo tempo.");
    throw e;
  }
  await audit("owner", `videos.single_test.${status.toLowerCase()}`, dest.id);
  if (r0 instanceof Error) throw new Error(status === "UNCERTAIN" ? "Resultado incerto: confira no grupo antes de qualquer coisa." : `Telegram recusou: ${redact(r0.message)}`);
  return "enviado" as const;
}
