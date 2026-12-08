// Ciclo do agendador. Pode ser chamado várias vezes (ou em paralelo) sem duplicar nada:
// cada envio é reservado de forma atômica e cada aviso tem chave única.
import { prisma } from "./db";
import { processDuePosts, rebuildSchedule, recoverStuck } from "./videos/service";
import { deliverPendingInvites, flushOutbox, queueExpiryReminders, removeExpired } from "./vip/service";
import { processDueAffiliates } from "./affiliates";

export async function tick(now = new Date()) {
  const stuck = await recoverStuck(now);
  const videoBots = await prisma.bot.findMany({ where: { module: "VIDEOS" }, select: { id: true } });
  for (const b of videoBots) await rebuildSchedule(b.id, now);
  const posts = await processDuePosts(now);
  for (const b of videoBots) await rebuildSchedule(b.id, now);
  const affiliates = await processDueAffiliates(now);
  const invites = await deliverPendingInvites(now);
  const reminders = await queueExpiryReminders(now);
  const expired = await removeExpired(now);
  const notifications = await flushOutbox(now);
  return { at: now.toISOString(), stuck, posts, affiliates, invites, reminders, expired, notifications };
}
