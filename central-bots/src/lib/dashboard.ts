import type { Bot, BotModule } from "@prisma/client";
import { prisma } from "./db";
import { consultasFlags } from "./config";

export function moduleStatus(bots: Bot[], module: BotModule): string {
  const mine = bots.filter((b) => b.module === module);
  if (module === "CONSULTAS" && !consultasFlags().cnpj && !consultasFlags().titular) return "DISABLED";
  if (!mine.length) return "NOT_CONNECTED";
  if (mine.some((b) => b.status === "ERROR")) return "ERROR";
  if (mine.every((b) => b.paused)) return "PAUSED";
  if (mine.some((b) => b.status === "CONNECTED")) return "CONNECTED";
  return mine[0].status;
}

export async function homeData(now = new Date()) {
  const bots = await prisma.bot.findMany({ orderBy: { createdAt: "asc" } });
  const [nextPost, queued, lastResults, review, pendingBatches, affPending, affScheduled, activePasses] = await Promise.all([
    prisma.scheduledPost.findFirst({ where: { status: "QUEUED", slotAt: { gte: new Date(now.getTime() - 30 * 60e3) } }, orderBy: { slotAt: "asc" }, include: { video: true, destination: true } }),
    prisma.scheduledPost.count({ where: { status: "QUEUED" } }),
    prisma.scheduledPost.findMany({ where: { status: { in: ["SENT", "SIMULATED", "FAILED", "UNCERTAIN"] } }, orderBy: { finishedAt: "desc" }, take: 4, include: { video: true, destination: true } }),
    prisma.scheduledPost.count({ where: { status: { in: ["UNCERTAIN", "FAILED"] }, reviewNote: null } }),
    prisma.importBatch.count({ where: { status: "PREVIEW" } }),
    prisma.affiliateLink.count({ where: { status: "PENDING_REVIEW" } }),
    prisma.affiliateLink.count({ where: { status: "SCHEDULED" } }),
    prisma.vipPass.count({ where: { status: "ACTIVE", validUntil: { gt: now } } }),
  ]);
  return { bots, nextPost, queued, lastResults, review, pendingBatches, affPending, affScheduled, activePasses };
}
