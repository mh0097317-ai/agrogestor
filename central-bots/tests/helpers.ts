import { prisma } from "@/lib/db";
import { encryptSecret } from "@/lib/crypto";
import { __setTelegramFactory } from "@/lib/telegram/gate";
import type { DriveFile } from "@/lib/drive";

export type Call = { method: string; params: any };

// Telegram falso: registra chamadas e responde conforme um roteiro.
export function fakeTelegram(live: boolean, handlers: Record<string, (p: any) => any> = {}) {
  const calls: Call[] = [];
  __setTelegramFactory(
    () => ({
      async call(method: string, params?: any) {
        const p = params instanceof FormData ? Object.fromEntries(params.entries()) : params;
        calls.push({ method, params: p });
        if (handlers[method]) return handlers[method](p);
        if (method.startsWith("send")) return { message_id: calls.length };
        if (method === "createChatInviteLink") return { invite_link: `https://t.me/+fake${calls.length}` };
        return true;
      },
    }),
    live,
  );
  return calls;
}

export async function makeVideoBot(opts: { vip?: boolean; free?: boolean; test?: boolean } = { vip: true, free: true }) {
  const bot = await prisma.bot.create({
    data: { module: "VIDEOS", name: "Vídeos", environment: "TEST", tokenEncrypted: encryptSecret("123456:" + "A".repeat(35)), status: "CONNECTED" },
  });
  if (opts.vip !== false) await prisma.destination.create({ data: { botId: bot.id, kind: "VIP", chatId: "-1001111111111", authorized: true, verifiedAt: new Date() } });
  if (opts.free !== false) await prisma.destination.create({ data: { botId: bot.id, kind: "FREE", chatId: "-1002222222222", authorized: true, verifiedAt: new Date() } });
  if (opts.test) await prisma.destination.create({ data: { botId: bot.id, kind: "TEST", chatId: "-1003333333333", authorized: true, verifiedAt: new Date() } });
  return bot;
}

let n = 0;
export function file(over: Partial<DriveFile> = {}): DriveFile {
  n++;
  return {
    id: `file${n}xxxxxxxxxx`,
    name: `video-${String(n).padStart(3, "0")}.mp4`,
    mimeType: "video/mp4",
    size: String(10 * 1024 * 1024),
    md5Checksum: `md5-${n}-${Math.random()}`,
    canDownload: true,
    commercialLicense: true,
    ...over,
  };
}

// 2026-12-07 é segunda; Brasília = UTC-3
export const BRT = (iso: string) => new Date(`${iso}-03:00`);
