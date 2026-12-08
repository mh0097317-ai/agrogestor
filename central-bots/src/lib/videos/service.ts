// Vídeos VIP: importação, revisão, fila e envio.
import type { Prisma, Video } from "@prisma/client";
import { prisma } from "../db";
import { videoSettings } from "../config";
import { audit } from "../audit";
import { getDriveSource, type DriveFile } from "../drive";
import { checkFiles } from "./validate";
import { assignSlots } from "./slots";
import { act, isLive } from "../telegram/gate";
import { TelegramError, TelegramUncertainError } from "../telegram/api";
import { redact } from "../crypto";

const LEAD_MS = 60 * 1000;
export const STUCK_MS = 10 * 60 * 1000;

type Tx = Prisma.TransactionClient;

// ─────────── Importação (nunca publica nada) ───────────

export async function importFiles(botId: string, files: DriveFile[], meta: { source: "drive" | "manifest"; sourceRef?: string; label: string }) {
  const bot = await prisma.bot.findUniqueOrThrow({ where: { id: botId } });
  if (bot.module !== "VIDEOS") throw new Error("Este bot não é do módulo de vídeos.");
  const settings = videoSettings(bot.settings);
  const existing = await prisma.video.findMany({ where: { botId }, select: { sourceFileId: true, md5: true } });
  const checked = checkFiles(
    files,
    { sourceFileIds: new Set(existing.map((e) => e.sourceFileId)), md5s: new Set(existing.map((e) => e.md5).filter(Boolean) as string[]) },
    settings,
  );
  const batch = await prisma.importBatch.create({
    data: {
      botId,
      source: meta.source,
      sourceRef: meta.sourceRef,
      label: meta.label,
      videos: {
        create: checked.map((f) => ({
          botId,
          sourceFileId: f.id,
          name: f.name,
          mimeType: f.mimeType,
          sizeBytes: f.size ? BigInt(f.size) : null,
          md5: f.md5Checksum,
          durationSec: f.durationSec,
          canDownload: f.canDownload,
          commercialLicense: f.commercialLicense,
          status: f.status,
          issues: f.issues as unknown as Prisma.InputJsonValue,
        })),
      },
    },
    include: { videos: true },
  });
  await audit("owner", "videos.import", batch.id, { total: checked.length, invalid: checked.filter((c) => c.status === "INVALID").length, duplicate: checked.filter((c) => c.status === "DUPLICATE").length });
  return batch;
}

export async function importFromDrive(botId: string, folderId: string, label: string) {
  const files = await getDriveSource().listFolder(folderId.trim());
  return importFiles(botId, files, { source: "drive", sourceRef: folderId.trim(), label });
}

// ─────────── Revisão do lote ───────────

export async function approveBatch(batchId: string, opts: { commercialAttested: boolean; excludeVideoIds?: string[] }, now = new Date()) {
  if (!opts.commercialAttested) throw new Error("Confirme que o material está autorizado para uso comercial.");
  const batch = await prisma.importBatch.findUniqueOrThrow({ where: { id: batchId }, include: { bot: true } });
  if (batch.status !== "PREVIEW") throw new Error("Este lote já foi revisado.");
  const settings = videoSettings(batch.bot.settings);
  await prisma.$transaction(async (tx) => {
    await lockBot(tx, batch.botId);
    const candidates = await tx.video.findMany({ where: { batchId, status: "PENDING_REVIEW" }, orderBy: { name: "asc" } });
    const excluded = new Set(opts.excludeVideoIds ?? []);
    const freeUsed = await tx.video.count({ where: { botId: batch.botId, tier: "FREE", status: { in: ["APPROVED", "PUBLISHED", "PAUSED"] } } });
    const maxPos = (await tx.video.aggregate({ where: { botId: batch.botId }, _max: { position: true } }))._max.position ?? 0;
    let free = freeUsed;
    let pos = maxPos;
    for (const v of candidates) {
      if (excluded.has(v.id)) {
        await tx.video.update({ where: { id: v.id }, data: { status: "REJECTED" } });
        continue;
      }
      if (free < settings.freeCount) {
        free++;
        await tx.video.update({ where: { id: v.id }, data: { status: "APPROVED", tier: "FREE", freeSlot: free } });
      } else {
        pos++;
        await tx.video.update({ where: { id: v.id }, data: { status: "APPROVED", tier: "VIP", position: pos } });
      }
    }
    await tx.importBatch.update({ where: { id: batchId }, data: { status: "APPROVED", approvedAt: now, commercialAttested: true, commercialAttestedAt: now } });
  });
  await audit("owner", "videos.batch.approve", batchId);
  await rebuildSchedule(batch.botId, now);
}

export async function rejectBatch(batchId: string) {
  const batch = await prisma.importBatch.findUniqueOrThrow({ where: { id: batchId } });
  if (batch.status !== "PREVIEW") throw new Error("Só lotes em revisão podem ser descartados.");
  await prisma.$transaction([
    prisma.video.updateMany({ where: { batchId, status: "PENDING_REVIEW" }, data: { status: "REJECTED" } }),
    prisma.importBatch.update({ where: { id: batchId }, data: { status: "REJECTED" } }),
  ]);
  await audit("owner", "videos.batch.reject", batchId);
}

export async function setBatchPaused(batchId: string, paused: boolean, now = new Date()) {
  const batch = await prisma.importBatch.findUniqueOrThrow({ where: { id: batchId } });
  if (!["APPROVED", "PAUSED"].includes(batch.status)) throw new Error("Só lotes aprovados podem ser pausados.");
  await prisma.importBatch.update({ where: { id: batchId }, data: { status: paused ? "PAUSED" : "APPROVED" } });
  await audit("owner", paused ? "videos.batch.pause" : "videos.batch.resume", batchId);
  await rebuildSchedule(batch.botId, now);
}

export async function setVideoPaused(videoId: string, paused: boolean, now = new Date()) {
  const v = await prisma.video.findUniqueOrThrow({ where: { id: videoId } });
  if (paused && v.status !== "APPROVED") throw new Error("Só vídeos aprovados podem ser pausados.");
  if (!paused && v.status !== "PAUSED") throw new Error("Vídeo não está pausado.");
  await prisma.video.update({ where: { id: videoId }, data: { status: paused ? "PAUSED" : "APPROVED" } });
  await rebuildSchedule(v.botId, now);
}

export async function moveVideo(videoId: string, direction: "up" | "down", now = new Date()) {
  const v = await prisma.video.findUniqueOrThrow({ where: { id: videoId } });
  if (v.tier !== "VIP" || v.position == null) throw new Error("Só vídeos da fila VIP podem ser reordenados.");
  const neighbor = await prisma.video.findFirst({
    where: {
      botId: v.botId,
      tier: "VIP",
      status: { in: ["APPROVED", "PAUSED"] },
      position: direction === "up" ? { lt: v.position } : { gt: v.position },
      posts: { none: { status: { in: ["SENT", "SIMULATED", "SENDING", "UNCERTAIN"] } } },
    },
    orderBy: { position: direction === "up" ? "desc" : "asc" },
  });
  if (!neighbor) return;
  await prisma.$transaction([
    prisma.video.update({ where: { id: v.id }, data: { position: neighbor.position } }),
    prisma.video.update({ where: { id: neighbor.id }, data: { position: v.position } }),
  ]);
  await rebuildSchedule(v.botId, now);
}

// ─────────── Fila ───────────

async function lockBot(tx: Tx, botId: string) {
  // Serializa reconstruções de fila do mesmo bot (painel x agendador).
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"queue:" + botId}))`;
}

export async function rebuildSchedule(botId: string, now = new Date()) {
  await prisma.$transaction(async (tx) => {
    await lockBot(tx, botId);
    const bot = await tx.bot.findUniqueOrThrow({ where: { id: botId }, include: { destinations: true } });
    const s = videoSettings(bot.settings);
    const graceStart = new Date(now.getTime() - s.graceMinutes * 60 * 1000);
    const eligibleWhere = { botId, status: "APPROVED" as const, batch: { status: "APPROVED" as const } };

    // Grátis: publicados assim que possível no destino de prévia.
    const freeDest = bot.destinations.find((d) => d.kind === "FREE" && d.authorized);
    if (freeDest) {
      const freeVideos = await tx.video.findMany({ where: { ...eligibleWhere, tier: "FREE", posts: { none: { destinationId: freeDest.id } } }, orderBy: { freeSlot: "asc" } });
      for (const v of freeVideos) await tx.scheduledPost.create({ data: { videoId: v.id, destinationId: freeDest.id, slotAt: now } });
      await tx.scheduledPost.updateMany({ where: { destinationId: freeDest.id, status: "QUEUED", slotAt: { lt: graceStart } }, data: { slotAt: now } });
    }

    // VIP: preenche os horários livres na ordem da fila.
    const vipDest = bot.destinations.find((d) => d.kind === "VIP" && d.authorized);
    if (!vipDest) {
      await tx.scheduledPost.deleteMany({ where: { status: "QUEUED", destination: { botId, kind: "VIP" } } });
      return;
    }
    const eligible = await tx.video.findMany({ where: { ...eligibleWhere, tier: "VIP" }, orderBy: { position: "asc" }, select: { id: true } });
    const eligibleIds = new Set(eligible.map((v) => v.id));
    const posts = await tx.scheduledPost.findMany({ where: { destinationId: vipDest.id } });
    const doneVideo = new Set(posts.filter((p) => p.status !== "QUEUED").map((p) => p.videoId));
    const taken = new Set(posts.filter((p) => p.status !== "QUEUED" && p.slotAt && p.slotAt >= graceStart).map((p) => p.slotAt!.getTime()));
    const queued = posts.filter((p) => p.status === "QUEUED");
    const keep = new Set<string>();
    for (const p of queued) {
      // Horário vencendo agora: mantém para o envio deste ciclo.
      if (eligibleIds.has(p.videoId) && p.slotAt && p.slotAt >= graceStart && p.slotAt <= now && !taken.has(p.slotAt.getTime())) {
        keep.add(p.videoId);
        taken.add(p.slotAt.getTime());
      }
    }
    for (const p of queued) {
      if (!eligibleIds.has(p.videoId)) await tx.scheduledPost.delete({ where: { id: p.id } });
    }
    const order = eligible.map((v) => v.id).filter((id) => !doneVideo.has(id) && !keep.has(id));
    const assigned = assignSlots(order, taken, new Date(now.getTime() + LEAD_MS), s.timezone, s.slots);
    const byVideo = new Map(queued.map((p) => [p.videoId, p]));
    // Libera horários antes de reatribuir (evita conflito temporário).
    for (const id of order) {
      const p = byVideo.get(id);
      const at = assigned.get(id);
      if (p && (!at || p.slotAt?.getTime() !== at.getTime())) await tx.scheduledPost.update({ where: { id: p.id }, data: { slotAt: null } });
    }
    for (const id of order) {
      const at = assigned.get(id);
      if (!at) continue;
      const p = byVideo.get(id);
      if (p) await tx.scheduledPost.update({ where: { id: p.id }, data: { slotAt: at } });
      else await tx.scheduledPost.create({ data: { videoId: id, destinationId: vipDest.id, slotAt: at } });
    }
  });
}

// ─────────── Envio ───────────

export async function recoverStuck(now = new Date()) {
  const r = await prisma.scheduledPost.updateMany({
    where: { status: "SENDING", claimedAt: { lt: new Date(now.getTime() - STUCK_MS) } },
    data: { status: "UNCERTAIN", error: "Processo interrompido durante o envio: confira no grupo antes de reenviar.", finishedAt: now },
  });
  return r.count;
}

export type SendSummary = { sent: number; simulated: number; failed: number; uncertain: number; skipped: number };

async function sendVideo(bot: { id: string; tokenEncrypted: string | null; environment: "TEST" | "PRODUCTION" }, video: Video, chatId: string) {
  return act<{ message_id: number }>(bot, "sendVideo", await buildVideoForm(video, chatId), { timeoutMs: 120_000 });
}

async function buildVideoForm(video: Video, chatId: string): Promise<FormData> {
  const form = new FormData();
  form.set("chat_id", chatId);
  form.set("supports_streaming", "true");
  if (isLive()) {
    const data = await getDriveSource().download(video.sourceFileId);
    form.set("video", new Blob([data], { type: video.mimeType ?? "video/mp4" }), video.name);
  }
  return form;
}

export async function processDuePosts(now = new Date()): Promise<SendSummary> {
  const summary: SendSummary = { sent: 0, simulated: 0, failed: 0, uncertain: 0, skipped: 0 };
  const due = await prisma.scheduledPost.findMany({
    where: { status: "QUEUED", slotAt: { lte: now } },
    include: { video: { include: { batch: true } }, destination: { include: { bot: true } } },
    orderBy: { slotAt: "asc" },
  });
  for (const post of due) {
    const bot = post.destination.bot;
    const s = videoSettings(bot.settings);
    if (post.slotAt! < new Date(now.getTime() - s.graceMinutes * 60 * 1000)) {
      summary.skipped++; // atrasado demais: a reconstrução da fila dá um novo horário
      continue;
    }
    if (bot.paused || !post.destination.authorized || post.video.status !== "APPROVED" || post.video.batch.status !== "APPROVED") {
      summary.skipped++;
      continue;
    }
    // Reserva atômica: só um processo consegue passar de QUEUED para SENDING.
    const claim = await prisma.scheduledPost.updateMany({
      where: { id: post.id, status: "QUEUED" },
      data: { status: "SENDING", claimedAt: now, attempts: { increment: 1 } },
    });
    if (claim.count !== 1) continue;
    try {
      const r = await sendVideo(bot, post.video, post.destination.chatId);
      if (r.simulated) {
        await prisma.scheduledPost.update({ where: { id: post.id }, data: { status: "SIMULATED", finishedAt: now } });
        summary.simulated++;
      } else {
        await prisma.$transaction([
          prisma.scheduledPost.update({ where: { id: post.id }, data: { status: "SENT", finishedAt: now, telegramMessageId: String(r.result.message_id) } }),
          prisma.video.update({ where: { id: post.videoId }, data: { status: "PUBLISHED" } }),
        ]);
        summary.sent++;
      }
    } catch (e) {
      if (e instanceof TelegramError && e.code === 429 && post.attempts < 3) {
        await prisma.scheduledPost.update({ where: { id: post.id }, data: { status: "QUEUED", error: `Limite do Telegram; nova tentativa em ${e.retryAfter ?? "?"}s` } });
        summary.skipped++;
      } else if (e instanceof TelegramError) {
        await prisma.scheduledPost.update({ where: { id: post.id }, data: { status: "FAILED", error: e.message, finishedAt: now } });
        summary.failed++;
      } else if (e instanceof TelegramUncertainError) {
        await prisma.scheduledPost.update({ where: { id: post.id }, data: { status: "UNCERTAIN", error: e.message, finishedAt: now } });
        summary.uncertain++;
      } else {
        // Falha antes de chamar o Telegram (ex.: download do Drive): nada foi enviado.
        await prisma.scheduledPost.update({ where: { id: post.id }, data: { status: "FAILED", error: redact((e as Error).message), finishedAt: now } });
        summary.failed++;
      }
    }
  }
  return summary;
}

// ─────────── Revisão de envios incertos/falhos ───────────

export async function resolvePost(postId: string, resolution: "confirm_sent" | "requeue" | "drop", now = new Date()) {
  const post = await prisma.scheduledPost.findUniqueOrThrow({ where: { id: postId }, include: { destination: true } });
  if (!["UNCERTAIN", "FAILED"].includes(post.status)) throw new Error("Só envios incertos ou com falha podem ser revisados.");
  if (resolution === "confirm_sent") {
    await prisma.$transaction([
      prisma.scheduledPost.update({ where: { id: postId }, data: { status: "SENT", reviewNote: "Confirmado manualmente no grupo" } }),
      prisma.video.update({ where: { id: post.videoId }, data: { status: "PUBLISHED" } }),
    ]);
  } else if (resolution === "requeue") {
    // Volta para a fila: recebe o próximo horário livre.
    await prisma.scheduledPost.delete({ where: { id: postId } });
  } else {
    await prisma.$transaction([
      prisma.scheduledPost.update({ where: { id: postId }, data: { reviewNote: "Descartado na revisão" } }),
      prisma.video.update({ where: { id: post.videoId }, data: { status: "REJECTED" } }),
    ]);
  }
  await audit("owner", `videos.post.${resolution}`, postId);
  await rebuildSchedule(post.destination.botId, now);
}

// Envio único de validação: 1 vídeo para o destino de TESTE, só com a trava liberada.
export async function sendSingleTestVideo(videoId: string, now = new Date()) {
  const video = await prisma.video.findUniqueOrThrow({ where: { id: videoId }, include: { bot: { include: { destinations: true } } } });
  const dest = video.bot.destinations.find((d) => d.kind === "TEST" && d.authorized && d.verifiedAt);
  if (!dest) throw new Error("Cadastre, autorize e verifique um destino de TESTE primeiro.");
  if (!["APPROVED", "PENDING_REVIEW"].includes(video.status)) throw new Error("Escolha um vídeo válido.");
  const existing = await prisma.scheduledPost.findUnique({ where: { videoId_destinationId: { videoId, destinationId: dest.id } } });
  if (existing) throw new Error("Este vídeo já foi usado no teste. Revise o histórico antes de repetir.");
  const post = await prisma.scheduledPost.create({ data: { videoId, destinationId: dest.id, slotAt: now, status: "SENDING", claimedAt: now, attempts: 1 } });
  try {
    const r = await sendVideo(video.bot, video, dest.chatId);
    await prisma.scheduledPost.update({
      where: { id: post.id },
      data: r.simulated ? { status: "SIMULATED", finishedAt: now } : { status: "SENT", finishedAt: now, telegramMessageId: String(r.result.message_id) },
    });
    return r.simulated ? "simulado" : "enviado";
  } catch (e) {
    const uncertain = e instanceof TelegramUncertainError;
    await prisma.scheduledPost.update({ where: { id: post.id }, data: { status: uncertain ? "UNCERTAIN" : "FAILED", error: redact((e as Error).message), finishedAt: now } });
    throw e;
  }
}
