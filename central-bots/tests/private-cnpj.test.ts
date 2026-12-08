import { describe, expect, it, beforeEach, afterEach } from "vitest";
import { prisma } from "@/lib/db";
import { encryptSecret } from "@/lib/crypto";
import { addToLibrary, deliverNextVideo, setLibraryActive } from "@/lib/videos/private";
import { __setCnpjSource, buyCredits, handleCnpjText, handleCreditPayment, handleCreditRefund, setCreditPlan, isCreditPayload } from "@/lib/cnpj/service";
import { fakeTelegram, makeVideoBot } from "./helpers";

const USER = 4440001n;
const t0 = new Date("2026-12-08T15:00:00Z");

async function libraryOf(n: number) {
  const bot = await makeVideoBot();
  for (let i = 1; i <= n; i++) {
    const c = await prisma.testClip.create({ data: { botId: bot.id, fileId: `fid${i}`, fileUniqueId: `u${i}`, durationSec: 5, receivedAt: t0 } });
    await addToLibrary(c.id);
  }
  return bot;
}

describe("vídeos no privado: 3 grátis, depois passe", () => {
  it("modo seguro: 3 entregas simuladas, a 4ª pede passe e nada é enviado", async () => {
    const bot = await libraryOf(5);
    const calls = fakeTelegram(false);
    for (let i = 0; i < 3; i++) expect((await deliverNextVideo(bot.id, USER, Number(USER), t0)).result).toBe("simulated");
    expect((await deliverNextVideo(bot.id, USER, Number(USER), t0)).result).toBe("needs_pass");
    expect(calls.length).toBe(0); // simulado não chama o Telegram
    const views = await prisma.videoView.findMany({ where: { telegramUserId: USER } });
    expect(views.map((v) => v.status)).toEqual(["SIMULATED", "SIMULATED", "SIMULATED"]);
    expect(new Set(views.map((v) => v.videoId)).size).toBe(3);
  });

  it("com passe ativo continua; sem vídeos novos responde none_left", async () => {
    const bot = await libraryOf(4);
    fakeTelegram(true);
    await prisma.vipPass.create({ data: { telegramUserId: USER, botId: bot.id, environment: "TEST", validUntil: new Date(t0.getTime() + 86400e3) } });
    for (let i = 0; i < 4; i++) expect((await deliverNextVideo(bot.id, USER, Number(USER), t0)).result).toBe("sent");
    expect((await deliverNextVideo(bot.id, USER, Number(USER), t0)).result).toBe("none_left");
    expect(await prisma.videoView.count({ where: { free: false } })).toBe(1);
  });

  it("envio real é protegido; passe vencido não libera", async () => {
    const bot = await libraryOf(4);
    const calls = fakeTelegram(true);
    await prisma.vipPass.create({ data: { telegramUserId: USER, botId: bot.id, environment: "TEST", validUntil: new Date(t0.getTime() - 1000) } });
    for (let i = 0; i < 3; i++) await deliverNextVideo(bot.id, USER, Number(USER), t0);
    expect(calls.every((c) => c.method === "sendVideo" && c.params.protect_content === true)).toBe(true);
    expect((await deliverNextVideo(bot.id, USER, Number(USER), t0)).result).toBe("needs_pass");
  });

  it("pedidos simultâneos não passam do limite grátis", async () => {
    const bot = await libraryOf(6);
    fakeTelegram(false);
    await Promise.all(Array.from({ length: 6 }, () => deliverNextVideo(bot.id, USER, Number(USER), t0)));
    expect(await prisma.videoView.count({ where: { telegramUserId: USER } })).toBe(3);
  });

  it("vídeo pausado não é entregue; o mesmo vídeo não entra duas vezes na biblioteca", async () => {
    const bot = await libraryOf(1);
    const v = await prisma.libraryVideo.findFirstOrThrow();
    await expect(addToLibrary((await prisma.testClip.findFirstOrThrow()).id)).rejects.toThrow(/já está/);
    await setLibraryActive(v.id, false);
    fakeTelegram(false);
    expect((await deliverNextVideo(bot.id, USER, Number(USER), t0)).result).toBe("none_left");
  });
});

// ─── CNPJ ───
const VALID = "11222333000181";
async function cnpjBot() {
  return prisma.bot.create({ data: { module: "CONSULTAS", name: "CNPJ", environment: "TEST", tokenEncrypted: encryptSecret("123456:" + "B".repeat(35)), status: "CONNECTED" } });
}
const company = async (c: string) => ({ cnpj: c, razaoSocial: "EMPRESA TESTE LTDA", situacao: "ATIVA", uf: "SP", municipio: "SAO PAULO" });

describe("bot de CNPJ: 3 grátis, depois créditos", () => {
  beforeEach(() => {
    process.env.CONSULTAS_CNPJ_ENABLED = "true";
    __setCnpjSource(company);
  });
  afterEach(() => {
    delete process.env.CONSULTAS_CNPJ_ENABLED;
    __setCnpjSource(null);
  });

  it("desligado por padrão: não consulta a fonte", async () => {
    delete process.env.CONSULTAS_CNPJ_ENABLED;
    let hit = 0;
    __setCnpjSource(async (c) => (hit++, company(c)));
    const bot = await cnpjBot();
    fakeTelegram(false);
    expect(await handleCnpjText(bot.id, USER, 1, VALID)).toBe("cnpj_closed");
    expect(hit).toBe(0);
  });

  it("recusa CPF e CNPJ inválido sem gastar consulta", async () => {
    const bot = await cnpjBot();
    fakeTelegram(false);
    expect(await handleCnpjText(bot.id, USER, 1, "123.456.789-09")).toBe("cpf_blocked");
    expect(await handleCnpjText(bot.id, USER, 1, "11.222.333/0001-00")).toBe("cnpj_invalid");
    expect(await prisma.cnpjLookup.count()).toBe(0);
  });

  it("3 grátis, a 4ª pede créditos; não encontrado não desconta", async () => {
    const bot = await cnpjBot();
    fakeTelegram(false);
    __setCnpjSource(async () => null);
    expect(await handleCnpjText(bot.id, USER, 1, VALID)).toBe("cnpj_not_found");
    __setCnpjSource(company);
    for (let i = 0; i < 3; i++) expect(await handleCnpjText(bot.id, USER, 1, VALID, t0)).toBe("cnpj_free");
    expect(await handleCnpjText(bot.id, USER, 1, VALID, t0)).toBe("cnpj_needs_credit");
  });

  it("resposta não traz sócios", async () => {
    const bot = await cnpjBot();
    const calls = fakeTelegram(true);
    __setCnpjSource(async (c) => ({ ...(await company(c)), qsa: [{ nome_socio: "FULANO" }] }) as never);
    await handleCnpjText(bot.id, USER, 1, VALID);
    const text = calls.find((c) => c.method === "sendMessage")!.params.text as string;
    expect(text).toContain("EMPRESA TESTE LTDA");
    expect(text).not.toContain("FULANO");
  });

  it("compra: sem preço fica fechada; pagamento credita uma vez; reembolso retira", async () => {
    const bot = await cnpjBot();
    const calls = fakeTelegram(true);
    expect((await buyCredits(bot.id, USER)).ok).toBe(false);
    await setCreditPlan(bot.id, { priceStars: 100, packSize: 10, freeCount: 3 });
    expect((await buyCredits(bot.id, USER, t0)).ok).toBe(true);
    const inv = calls.find((c) => c.method === "sendInvoice")!.params;
    expect(isCreditPayload(inv.payload)).toBe(true);
    const sp = { currency: "XTR", total_amount: 100, invoice_payload: inv.payload, telegram_payment_charge_id: "ch1" };
    const wrong = await handleCreditPayment(bot.id, USER + 1n, sp, t0);
    expect(wrong).toBe("rejected");
    // pedido marcado como rejeitado mas ainda CREATED: o dono legítimo ainda paga
    const [a, b] = await Promise.all([handleCreditPayment(bot.id, USER, sp, t0), handleCreditPayment(bot.id, USER, sp, t0)]);
    expect([a, b].sort()).toEqual(["credited", "duplicate"]);
    let bal = await prisma.creditBalance.findFirstOrThrow({ where: { telegramUserId: USER } });
    expect(bal.credits).toBe(10);
    // esgota grátis e usa 1 crédito
    for (let i = 0; i < 3; i++) await handleCnpjText(bot.id, USER, 1, VALID, t0);
    expect(await handleCnpjText(bot.id, USER, 1, VALID, t0)).toBe("cnpj_credit");
    expect(await handleCreditRefund(bot.id, { telegram_payment_charge_id: "ch1" })).toBe("refunded");
    bal = await prisma.creditBalance.findFirstOrThrow({ where: { telegramUserId: USER } });
    expect(bal.credits).toBe(0);
  });

  it("consultas simultâneas não passam do grátis", async () => {
    const bot = await cnpjBot();
    fakeTelegram(false);
    const r = await Promise.all(Array.from({ length: 6 }, () => handleCnpjText(bot.id, USER, 1, VALID, t0)));
    expect(r.filter((x) => x === "cnpj_free").length).toBe(3);
    expect(r.filter((x) => x === "cnpj_needs_credit").length).toBe(3);
  });
});

describe("OfertApp somente leitura", async () => {
  const { ofertAppStatus, __setOfertAppFetcher } = await import("@/lib/ofertapp");
  afterEach(() => {
    __setOfertAppFetcher(null);
    delete process.env.OFERTAPP_URL;
    delete process.env.OFERTAPP_API_KEY;
  });

  it("sem URL: não conectado e nenhuma chamada", async () => {
    let n = 0;
    __setOfertAppFetcher(async () => (n++, new Response("{}")));
    expect((await ofertAppStatus()).configured).toBe(false);
    expect(n).toBe(0);
  });

  it("só faz GET em /health e /api/stats, com a chave no cabeçalho", async () => {
    process.env.OFERTAPP_URL = "https://ofertapp.example";
    process.env.OFERTAPP_API_KEY = "segredo-teste";
    const seen: { url: string; method?: string; key?: string }[] = [];
    __setOfertAppFetcher(async (url, init) => {
      seen.push({ url, method: init.method, key: (init.headers as Record<string, string>)["X-API-Key"] });
      return url.endsWith("/health")
        ? Response.json({ status: "ok", revision: "abc123", scheduler_running: true })
        : Response.json({ users: { total: 10, new_today: 2, active_today: 5 }, leads: 7, offers: 30 });
    });
    const s = await ofertAppStatus();
    expect(s).toMatchObject({ configured: true, health: { ok: true }, stats: { users: 10, offers: 30 } });
    expect(seen.map((x) => [x.method, new URL(x.url).pathname])).toEqual([["GET", "/health"], ["GET", "/api/stats"]]);
    expect(seen[0].key).toBeUndefined();
    expect(JSON.stringify(s)).not.toContain("segredo-teste");
  });

  it("recusa URL sem https", async () => {
    process.env.OFERTAPP_URL = "http://ofertapp.example";
    expect((await ofertAppStatus()).configured).toBe(false);
  });
});

describe("receber mensagens sem webhook", async () => {
  const { pollUpdates } = await import("@/lib/telegram/poll");
  it("trata /video de outra pessoa, confirma a leitura e não repete", async () => {
    const bot = await libraryOf(2);
    const batch = [{ update_id: 10, message: { message_id: 1, chat: { id: 5001, type: "private" }, from: { id: 5001 }, date: 1_796_000_000, text: "/video" } }];
    const calls = fakeTelegram(false, { getUpdates: (p) => (p.offset ? [] : batch) });
    const r = await pollUpdates(bot.id);
    expect(r.read).toBe(1);
    expect(r.error).toBeNull();
    expect(await prisma.videoView.count({ where: { telegramUserId: 5001n, status: "SIMULATED" } })).toBe(1);
    expect(calls.filter((c) => c.method === "getUpdates").at(-1)!.params.offset).toBe(11);
    await pollUpdates(bot.id); // mesma atualização de novo: ignorada
    expect(await prisma.videoView.count()).toBe(1);
  });
});
