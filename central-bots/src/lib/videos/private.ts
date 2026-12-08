// Vídeos entregues no PRIVADO do bot (formato b):
// cada pessoa vê os primeiros N vídeos grátis (padrão 3); do próximo em diante precisa de Passe ativo.
// Envio sempre por act(): com o Modo seguro ligado, nada sai de verdade (fica SIMULATED).
import { Prisma } from "@prisma/client";
import { prisma } from "../db";
import { act } from "../telegram/gate";
import { TelegramError } from "../telegram/api";
import { redact } from "../crypto";
import { audit } from "../audit";
import { videoSettings } from "../config";

const COUNTED = ["RESERVED", "SENT", "SIMULATED", "UNCERTAIN"];

export async function hasActivePass(telegramUserId: bigint, now: Date) {
  const p = await prisma.vipPass.findUnique({ where: { telegramUserId } });
  return !!p && p.status === "ACTIVE" && p.validUntil > now;
}

// ─── Biblioteca (dono) ───

export async function addToLibrary(clipId: string) {
  const clip = await prisma.testClip.findUniqueOrThrow({ where: { id: clipId } });
  const last = await prisma.libraryVideo.findFirst({ where: { botId: clip.botId }, orderBy: { position: "desc" } });
  try {
    const v = await prisma.libraryVideo.create({
      data: { botId: clip.botId, fileId: clip.fileId, fileUniqueId: clip.fileUniqueId, caption: clip.caption, durationSec: clip.durationSec, position: (last?.position ?? 0) + 1 },
    });
    await audit("owner", "library.add", v.id);
    return v;
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new Error("Esse vídeo já está na biblioteca.");
    throw e;
  }
}

export async function setLibraryActive(videoId: string, active: boolean) {
  await prisma.libraryVideo.update({ where: { id: videoId }, data: { active } });
  await audit("owner", active ? "library.activate" : "library.deactivate", videoId);
}

export async function moveLibraryVideo(videoId: string, dir: "up" | "down") {
  const v = await prisma.libraryVideo.findUniqueOrThrow({ where: { id: videoId } });
  const other = await prisma.libraryVideo.findFirst({
    where: { botId: v.botId, position: dir === "up" ? { lt: v.position } : { gt: v.position } },
    orderBy: { position: dir === "up" ? "desc" : "asc" },
  });
  if (!other) return;
  await prisma.$transaction([
    prisma.libraryVideo.update({ where: { id: v.id }, data: { position: other.position } }),
    prisma.libraryVideo.update({ where: { id: other.id }, data: { position: v.position } }),
  ]);
}

// ─── Entrega (cliente pediu /video no privado) ───

export type NextVideoResult =
  | { result: "sent" | "simulated"; free: boolean; viewed: number }
  | { result: "needs_pass"; viewed: number; freeCount: number }
  | { result: "none_left"; viewed: number }
  | { result: "busy" }
  | { result: "failed" | "uncertain"; error: string };

export async function deliverNextVideo(botId: string, telegramUserId: bigint, chatId: number, now = new Date()): Promise<NextVideoResult> {
  const bot = await prisma.bot.findUniqueOrThrow({ where: { id: botId } });
  const freeCount = videoSettings(bot.settings).freeCount;
  const pass = await hasActivePass(telegramUserId, now);

  // Reserva sob trava por pessoa: dois pedidos ao mesmo tempo não furam a cota grátis.
  let reserved: { viewId: string; fileId: string; free: boolean; viewed: number } | { result: NextVideoResult } ;
  try {
    reserved = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`dmvideo:${botId}:${telegramUserId}`}))`;
      const views = await tx.videoView.findMany({ where: { botId, telegramUserId }, select: { videoId: true, status: true } });
      const counted = views.filter((v) => COUNTED.includes(v.status));
      const viewed = counted.length;
      if (viewed >= freeCount && !pass) return { result: { result: "needs_pass", viewed, freeCount } as NextVideoResult };
      const seen = new Set(counted.map((v) => v.videoId));
      const next = await tx.libraryVideo.findFirst({ where: { botId, active: true, id: { notIn: [...seen] } }, orderBy: { position: "asc" } });
      if (!next) return { result: { result: "none_left", viewed } as NextVideoResult };
      const free = viewed < freeCount;
      const failed = views.find((v) => v.videoId === next.id && v.status === "FAILED");
      const view = failed
        ? await tx.videoView.update({ where: { botId_telegramUserId_videoId: { botId, telegramUserId, videoId: next.id } }, data: { status: "RESERVED", free, error: null, createdAt: now } })
        : await tx.videoView.create({ data: { botId, telegramUserId, videoId: next.id, free, status: "RESERVED", createdAt: now } });
      return { viewId: view.id, fileId: next.fileId, free, viewed };
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return { result: "busy" };
    throw e;
  }
  if ("result" in reserved) return reserved.result;

  try {
    const r = await act(bot, "sendVideo", { chat_id: chatId, video: reserved.fileId, protect_content: true });
    await prisma.videoView.update({
      where: { id: reserved.viewId },
      data: r.simulated ? { status: "SIMULATED" } : { status: "SENT", messageId: String((r.result as { message_id: number }).message_id) },
    });
    return { result: r.simulated ? "simulated" : "sent", free: reserved.free, viewed: reserved.viewed + 1 };
  } catch (e) {
    const definite = e instanceof TelegramError;
    const error = redact((e as Error).message);
    // Falha certa: libera para tentar de novo. Incerta: conta como entregue (não repete sozinho).
    await prisma.videoView.update({ where: { id: reserved.viewId }, data: { status: definite ? "FAILED" : "UNCERTAIN", error } });
    return { result: definite ? "failed" : "uncertain", error };
  }
}

export async function privateVideoStats(botId: string) {
  const [library, viewers, freeViews, paidViews] = await Promise.all([
    prisma.libraryVideo.findMany({ where: { botId }, orderBy: { position: "asc" }, include: { _count: { select: { views: true } } } }),
    prisma.videoView.groupBy({ by: ["telegramUserId"], where: { botId } }).then((r) => r.length),
    prisma.videoView.count({ where: { botId, free: true, status: { in: COUNTED } } }),
    prisma.videoView.count({ where: { botId, free: false, status: { in: COUNTED } } }),
  ]);
  return { library, viewers, freeViews, paidViews };
}
