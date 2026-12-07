import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { decryptSecret, safeEqual, redact } from "@/lib/crypto";
import { handleUpdate } from "@/lib/telegram/updates";

// Webhook do Telegram. Só aceita chamadas com o segredo do próprio bot no cabeçalho.
export async function POST(req: Request, ctx: RouteContext<"/api/telegram/[botId]">) {
  const { botId } = await ctx.params;
  const bot = await prisma.bot.findUnique({ where: { id: botId } });
  const header = req.headers.get("x-telegram-bot-api-secret-token") ?? "";
  if (!bot?.webhookSecret || !header || !safeEqual(header, decryptSecret(bot.webhookSecret))) {
    return NextResponse.json({ error: "não autorizado" }, { status: 401 });
  }
  let update: any;
  try {
    update = await req.json();
  } catch {
    return NextResponse.json({ error: "json inválido" }, { status: 400 });
  }
  if (typeof update?.update_id !== "number") return NextResponse.json({ ok: true });
  try {
    await handleUpdate(bot.id, update);
  } catch (e) {
    console.error("webhook", redact((e as Error).message));
    return NextResponse.json({ error: "falha" }, { status: 500 }); // Telegram reenvia
  }
  return NextResponse.json({ ok: true });
}
