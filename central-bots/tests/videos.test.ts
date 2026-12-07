import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { approveBatch, importFiles, moveVideo, processDuePosts, rebuildSchedule, recoverStuck, resolvePost, setBatchPaused, setVideoPaused, sendSingleTestVideo } from "@/lib/videos/service";
import { slotsFrom } from "@/lib/videos/slots";
import { tick } from "@/lib/cron";
import { BRT, fakeTelegram, file, makeVideoBot } from "./helpers";
import { TelegramUncertainError } from "@/lib/telegram/api";

async function vipQueue(botId: string) {
  return prisma.scheduledPost.findMany({
    where: { destination: { botId, kind: "VIP" } },
    include: { video: true },
    orderBy: { slotAt: "asc" },
  });
}

describe("horários", () => {
  it("12:00 e 19:00 de Brasília viram 15:00 e 22:00 UTC", () => {
    const it = slotsFrom(BRT("2026-12-07T08:00:00"), "America/Sao_Paulo", ["12:00", "19:00"]);
    const got = [it.next().value, it.next().value, it.next().value].map((d) => d!.toISOString());
    expect(got).toEqual(["2026-12-07T15:00:00.000Z", "2026-12-07T22:00:00.000Z", "2026-12-08T15:00:00.000Z"]);
  });
});

describe("importação", () => {
  it("mostra a lista antes de aprovar e não publica nada na importação", async () => {
    const bot = await makeVideoBot();
    const calls = fakeTelegram(true);
    const batch = await importFiles(bot.id, [file(), file()], { source: "manifest", label: "lote" });
    expect(batch.status).toBe("PREVIEW");
    expect(await prisma.scheduledPost.count()).toBe(0);
    expect(calls).toHaveLength(0);
  });

  it("marca inválidos e duplicados, com motivo por arquivo", async () => {
    const bot = await makeVideoBot();
    const a = file();
    await importFiles(bot.id, [a], { source: "manifest", label: "1" });
    const batch = await importFiles(
      bot.id,
      [
        { ...a }, // mesmo id
        file({ md5Checksum: a.md5Checksum }), // mesmo conteúdo
        file({ mimeType: "video/quicktime" }),
        file({ size: String(80 * 1024 * 1024) }),
        file({ canDownload: false }),
        file({ size: undefined }),
        file({ commercialLicense: false }),
        file(),
      ],
      { source: "manifest", label: "2" },
    );
    const st = batch.videos.map((v) => [v.status, (v.issues as any[]).map((i) => i.code).join(",")]);
    expect(st).toEqual([
      ["DUPLICATE", "dup_id"],
      ["DUPLICATE", "dup_md5"],
      ["INVALID", "format"],
      ["INVALID", "too_large"],
      ["INVALID", "no_download"],
      ["INVALID", "size_unknown"],
      ["PENDING_REVIEW", "license"], // aviso: exige a declaração na aprovação
      ["PENDING_REVIEW", ""],
    ]);
  });

  it("aprovação exige declaração de uso comercial", async () => {
    const bot = await makeVideoBot();
    const batch = await importFiles(bot.id, [file()], { source: "manifest", label: "x" });
    await expect(approveBatch(batch.id, { commercialAttested: false })).rejects.toThrow(/uso comercial/);
  });
});

describe("fila VIP", () => {
  it("3 grátis fixos fora da cota; do 4º em diante 2 por dia às 12h e 19h", async () => {
    const bot = await makeVideoBot();
    const now = BRT("2026-12-07T09:00:00");
    const batch = await importFiles(bot.id, Array.from({ length: 8 }, () => file()), { source: "manifest", label: "8" });
    await approveBatch(batch.id, { commercialAttested: true }, now);
    const vids = await prisma.video.findMany({ where: { botId: bot.id }, orderBy: { name: "asc" } });
    expect(vids.filter((v) => v.tier === "FREE").map((v) => v.freeSlot)).toEqual([1, 2, 3]);
    const q = await vipQueue(bot.id);
    expect(q.map((p) => p.slotAt!.toISOString())).toEqual([
      "2026-12-07T15:00:00.000Z",
      "2026-12-07T22:00:00.000Z",
      "2026-12-08T15:00:00.000Z",
      "2026-12-08T22:00:00.000Z",
      "2026-12-09T15:00:00.000Z",
    ]);
    const free = await prisma.scheduledPost.count({ where: { destination: { kind: "FREE" } } });
    expect(free).toBe(3);
  });

  it("lote novo ocupa os horários livres seguintes", async () => {
    const bot = await makeVideoBot({ vip: true, free: false });
    const now = BRT("2026-12-07T09:00:00");
    const b1 = await importFiles(bot.id, Array.from({ length: 5 }, () => file()), { source: "manifest", label: "1" });
    await approveBatch(b1.id, { commercialAttested: true }, now); // 3 grátis + 2 VIP (hoje 12h/19h)
    const b2 = await importFiles(bot.id, [file(), file()], { source: "manifest", label: "2" });
    await approveBatch(b2.id, { commercialAttested: true }, now);
    const q = await vipQueue(bot.id);
    expect(q.map((p) => [p.video.batchId === b2.id, p.slotAt!.toISOString()])).toEqual([
      [false, "2026-12-07T15:00:00.000Z"],
      [false, "2026-12-07T22:00:00.000Z"],
      [true, "2026-12-08T15:00:00.000Z"],
      [true, "2026-12-08T22:00:00.000Z"],
    ]);
  });

  it("reordenar e pausar reorganizam os horários", async () => {
    const bot = await makeVideoBot({ vip: true, free: false });
    const now = BRT("2026-12-07T09:00:00");
    const b = await importFiles(bot.id, Array.from({ length: 6 }, () => file()), { source: "manifest", label: "1" });
    await approveBatch(b.id, { commercialAttested: true }, now);
    let q = await vipQueue(bot.id);
    const [first, second, third] = q.map((p) => p.videoId);
    await moveVideo(second, "up", now);
    q = await vipQueue(bot.id);
    expect(q.map((p) => p.videoId)).toEqual([second, first, third]);
    await setVideoPaused(second, true, now);
    q = await vipQueue(bot.id);
    expect(q.map((p) => p.videoId)).toEqual([first, third]);
    expect(q[0].slotAt!.toISOString()).toBe("2026-12-07T15:00:00.000Z");
    await setBatchPaused(b.id, true, now);
    expect(await vipQueue(bot.id)).toHaveLength(0);
    await setBatchPaused(b.id, false, now);
    await setVideoPaused(second, false, now);
    expect((await vipQueue(bot.id)).map((p) => p.videoId)).toEqual([second, first, third]);
  });

  it("envia no horário certo, uma vez só, mesmo com dois ciclos e reinício", async () => {
    const bot = await makeVideoBot({ vip: true, free: false });
    const calls = fakeTelegram(true);
    const { __setDriveSource } = await import("@/lib/drive");
    __setDriveSource({ listFolder: async () => [], download: async () => new ArrayBuffer(8) });
    const b = await importFiles(bot.id, Array.from({ length: 5 }, () => file()), { source: "manifest", label: "1" });
    await approveBatch(b.id, { commercialAttested: true }, BRT("2026-12-07T09:00:00"));

    await tick(BRT("2026-12-07T11:59:00"));
    expect(calls.filter((c) => c.method === "sendVideo")).toHaveLength(0);

    await Promise.all([tick(BRT("2026-12-07T12:01:00")), tick(BRT("2026-12-07T12:01:00"))]);
    await tick(BRT("2026-12-07T12:05:00")); // "reinício": novo processo, mesmo banco
    const sends = calls.filter((c) => c.method === "sendVideo");
    expect(sends).toHaveLength(1);
    expect(sends[0].params.chat_id).toBe("-1001111111111");
    const q = await vipQueue(bot.id);
    expect(q.map((p) => p.status)).toEqual(["SENT", "QUEUED"]);
    await tick(BRT("2026-12-07T19:00:30"));
    expect(calls.filter((c) => c.method === "sendVideo")).toHaveLength(2);
  });

  it("envio incerto vai para revisão e não é repetido às cegas", async () => {
    const bot = await makeVideoBot({ vip: true, free: false });
    const { __setDriveSource } = await import("@/lib/drive");
    __setDriveSource({ listFolder: async () => [], download: async () => new ArrayBuffer(8) });
    const calls = fakeTelegram(true, {
      sendVideo: () => {
        throw new TelegramUncertainError("timeout");
      },
    });
    const b = await importFiles(bot.id, Array.from({ length: 5 }, () => file()), { source: "manifest", label: "1" });
    await approveBatch(b.id, { commercialAttested: true }, BRT("2026-12-07T09:00:00"));
    await tick(BRT("2026-12-07T12:00:10"));
    await tick(BRT("2026-12-07T12:10:00"));
    expect(calls.filter((c) => c.method === "sendVideo")).toHaveLength(1);
    const q = await vipQueue(bot.id);
    expect(q[0].status).toBe("UNCERTAIN");
    // o vídeo seguinte não "rouba" o horário nem o vídeo incerto é reenviado
    expect(q.filter((p) => p.status === "QUEUED")).toHaveLength(1);
    await resolvePost(q[0].id, "confirm_sent", BRT("2026-12-07T12:20:00"));
    expect((await prisma.video.findUnique({ where: { id: q[0].videoId } }))?.status).toBe("PUBLISHED");
  });

  it("processo interrompido durante o envio vira INCERTO", async () => {
    const bot = await makeVideoBot({ vip: true, free: false });
    const b = await importFiles(bot.id, Array.from({ length: 4 }, () => file()), { source: "manifest", label: "1" });
    await approveBatch(b.id, { commercialAttested: true }, BRT("2026-12-07T09:00:00"));
    const p = (await vipQueue(bot.id))[0];
    await prisma.scheduledPost.update({ where: { id: p.id }, data: { status: "SENDING", claimedAt: BRT("2026-12-07T12:00:00") } });
    expect(await recoverStuck(BRT("2026-12-07T12:20:00"))).toBe(1);
    expect((await prisma.scheduledPost.findUnique({ where: { id: p.id } }))?.status).toBe("UNCERTAIN");
  });

  it("com a trava desligada nada chega ao Telegram (SIMULADO)", async () => {
    const bot = await makeVideoBot({ vip: true, free: true });
    const calls = fakeTelegram(false);
    const b = await importFiles(bot.id, Array.from({ length: 4 }, () => file()), { source: "manifest", label: "1" });
    await approveBatch(b.id, { commercialAttested: true }, BRT("2026-12-07T09:00:00"));
    const r = await tick(BRT("2026-12-07T12:00:30"));
    expect(calls).toHaveLength(0);
    expect(r.posts.simulated).toBe(4); // 3 grátis + 1 VIP
  });

  it("bot pausado não envia e o horário perdido é reagendado, sem rajada", async () => {
    const bot = await makeVideoBot({ vip: true, free: false });
    const b = await importFiles(bot.id, Array.from({ length: 5 }, () => file()), { source: "manifest", label: "1" });
    await approveBatch(b.id, { commercialAttested: true }, BRT("2026-12-07T09:00:00"));
    await prisma.bot.update({ where: { id: bot.id }, data: { paused: true } });
    await tick(BRT("2026-12-07T12:00:30"));
    await tick(BRT("2026-12-07T14:00:00"));
    await prisma.bot.update({ where: { id: bot.id }, data: { paused: false } });
    await rebuildSchedule(bot.id, BRT("2026-12-07T14:00:00"));
    const q = await vipQueue(bot.id);
    expect(q.map((p) => [p.status, p.slotAt!.toISOString()])).toEqual([
      ["QUEUED", "2026-12-07T22:00:00.000Z"],
      ["QUEUED", "2026-12-08T15:00:00.000Z"],
    ]);
  });

  it("envio único de validação só vai ao destino de TESTE e não se repete", async () => {
    const bot = await makeVideoBot({ vip: true, free: false, test: true });
    const calls = fakeTelegram(true);
    const { __setDriveSource } = await import("@/lib/drive");
    __setDriveSource({ listFolder: async () => [], download: async () => new ArrayBuffer(8) });
    const b = await importFiles(bot.id, [file()], { source: "manifest", label: "1" });
    const v = b.videos[0];
    expect(await sendSingleTestVideo(v.id)).toBe("enviado");
    await expect(sendSingleTestVideo(v.id)).rejects.toThrow(/já foi usado/);
    expect(calls.filter((c) => c.method === "sendVideo").map((c) => c.params.chat_id)).toEqual(["-1003333333333"]);
  });
});
