// Dados FICTÍCIOS para homologação/apresentação. Não conecta nada real, não usa tokens.
// Uso: DATABASE_URL=... npm run demo:seed
import { prisma } from "../src/lib/db";
import { importFiles, approveBatch } from "../src/lib/videos/service";
import { setAllowedDomains } from "../src/lib/bots";
import { importAffiliateLinks } from "../src/lib/affiliates";
import { tick } from "../src/lib/cron";

async function main() {
  if (process.env.TELEGRAM_LIVE_ACTIONS === "true") throw new Error("Recusado: a trava de envios precisa estar desligada.");
  if (await prisma.bot.count()) throw new Error("Banco já tem bots; o seed de demonstração só roda em banco vazio.");
  const now = new Date();
  const bot = await prisma.bot.create({
    data: { module: "VIDEOS", name: "Bot de vídeos (homologação)", environment: "TEST", status: "CONNECTED", username: "exemplo_videos_bot", lastCheckAt: now },
  });
  await prisma.destination.createMany({
    data: [
      { botId: bot.id, kind: "TEST", chatId: "-1000000000001", title: "Grupo de teste", chatType: "supergroup", authorized: true, verifiedAt: now },
      { botId: bot.id, kind: "FREE", chatId: "-1000000000002", title: "Prévia grátis", chatType: "channel", authorized: true, verifiedAt: now },
      { botId: bot.id, kind: "VIP", chatId: "-1000000000003", title: "Grupo VIP", chatType: "supergroup", authorized: true, verifiedAt: now },
    ],
  });
  const f = (i: number, over: Record<string, unknown> = {}) => ({
    id: `demo-file-${String(i).padStart(3, "0")}`,
    name: `aula-${String(i).padStart(2, "0")}.mp4`,
    mimeType: "video/mp4",
    size: String((12 + i) * 1024 * 1024),
    md5Checksum: `demo-md5-${i}`,
    canDownload: true,
    commercialLicense: true,
    ...over,
  });
  const b1 = await importFiles(bot.id, [1, 2, 3, 4, 5, 6, 7, 8].map((i) => f(i)), { source: "manifest", label: "Lote 1 — aulas" });
  await approveBatch(b1.id, { commercialAttested: true }, now);
  await tick(now); // grátis viram SIMULADO
  await importFiles(
    bot.id,
    [f(9), f(10, { name: "bastidores.mov", mimeType: "video/quicktime" }), f(11, { size: String(90 * 1024 * 1024), name: "show-completo.mp4" }), f(12, { md5Checksum: "demo-md5-3", name: "aula-03-copia.mp4" })],
    { source: "manifest", label: "Lote 2 — novos" },
  );
  const aff = await prisma.bot.create({ data: { module: "AFILIADOS", name: "Bot de ofertas", environment: "TEST" } });
  await prisma.destination.create({ data: { botId: aff.id, kind: "AFFILIATE", chatId: "-1000000000009", title: "Canal de ofertas", authorized: false } });
  await setAllowedDomains(aff.id, "loja.exemplo.com");
  await importAffiliateLinks(aff.id, "https://loja.exemplo.com/p/fone | Fone sem fio | R$ 99\nhttps://outra.exemplo.net/x | Domínio não autorizado");
  console.log("Demonstração criada (dados fictícios).");
}

main().finally(() => prisma.$disconnect());
