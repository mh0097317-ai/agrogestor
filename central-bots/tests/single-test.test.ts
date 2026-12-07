import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { __setSingleTestSend } from "@/lib/telegram/gate";
import { fetchOwnerClips, sendSingleTestClip } from "@/lib/videos/single-test";
import { tick } from "@/lib/cron";
import { fakeTelegram, makeVideoBot } from "./helpers";

const OWNER = 777000111;
const upd = (id: number, from: number, chatType = "private") => ({
  update_id: id,
  message: { chat: { id: from, type: chatType }, from: { id: from }, date: 1_796_000_000, video: { file_id: `fid${id}`, file_unique_id: `u${id}`, duration: 8, mime_type: "video/mp4" } },
});

async function setup(handlers: Record<string, (p: any) => any> = {}) {
  const bot = await makeVideoBot({ vip: true, free: true, test: true });
  await prisma.destination.updateMany({ where: { botId: bot.id, kind: "TEST" }, data: { permissions: [{ key: "private", label: "privado", ok: true, required: true }] } });
  const calls = fakeTelegram(false, {
    getUpdates: (p) => (p.offset ? [] : [upd(1, OWNER), upd(2, 999), upd(3, OWNER, "group")]),
    ...handlers,
  });
  await fetchOwnerClips(bot.id);
  const clip = await prisma.testClip.findFirstOrThrow();
  return { bot, calls, clip };
}

describe("envio único de validação", () => {
  it("guarda só vídeos do proprietário no privado, sem enviar nada", async () => {
    const { calls } = await setup();
    expect(await prisma.testClip.count()).toBe(1);
    expect(calls.every((c) => c.method === "getUpdates")).toBe(true);
  });

  it("com a trava desligada, apenas simula", async () => {
    const { clip, calls } = await setup();
    expect(await sendSingleTestClip(clip.id, { confirm: true })).toBe("simulado");
    expect(calls.some((c) => c.method === "sendVideo")).toBe(false);
  });

  it("com a trava ligada, envia exatamente uma vez ao grupo de TESTE", async () => {
    const { clip, calls } = await setup();
    __setSingleTestSend(true);
    expect(await sendSingleTestClip(clip.id, { confirm: true })).toBe("enviado");
    const sends = calls.filter((c) => c.method === "sendVideo");
    expect(sends).toHaveLength(1);
    expect(sends[0].params.chat_id).toBe("-1003333333333");
    await expect(sendSingleTestClip(clip.id, { confirm: true })).rejects.toThrow(/já foi usado/);
    expect(calls.filter((c) => c.method === "sendVideo")).toHaveLength(1);
  });

  it("exige confirmação e grupo privado", async () => {
    const { clip, bot } = await setup();
    __setSingleTestSend(true);
    await expect(sendSingleTestClip(clip.id, { confirm: false })).rejects.toThrow(/confirmação/);
    await prisma.destination.updateMany({ where: { botId: bot.id, kind: "TEST" }, data: { permissions: [{ key: "private", label: "privado", ok: false, required: true }] } });
    await expect(sendSingleTestClip(clip.id, { confirm: true })).rejects.toThrow(/privado/);
  });

  it("falha incerta ocupa a vaga e não repete", async () => {
    const { TelegramUncertainError } = await import("@/lib/telegram/api");
    const { clip, calls } = await setup({ sendVideo: () => { throw new TelegramUncertainError("timeout"); } });
    __setSingleTestSend(true);
    await expect(sendSingleTestClip(clip.id, { confirm: true })).rejects.toThrow(/incerto/);
    await expect(sendSingleTestClip(clip.id, { confirm: true })).rejects.toThrow(/já foi usado/);
    expect(calls.filter((c) => c.method === "sendVideo")).toHaveLength(1);
  });

  it("a trava do envio único não libera fila, cobrança nem convites", async () => {
    const { calls } = await setup();
    __setSingleTestSend(true);
    const before = calls.length;
    await tick();
    const mutating = calls.slice(before).filter((c) => /^(send|create|approve|decline|ban|unban|answer|refund)/.test(c.method));
    expect(mutating).toHaveLength(0);
  });
});
