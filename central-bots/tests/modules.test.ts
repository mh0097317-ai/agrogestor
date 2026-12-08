import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { approveLink, composeMessage, importAffiliateLinks, processDueAffiliates, confirmPrice } from "@/lib/affiliates";
import { setAllowedDomains } from "@/lib/bots";
import { containsCpf, holderRecord, holderRecords, isValidCnpj, lookupCnpj, ModuleDisabledError } from "@/lib/consultas";
import { handleUpdate } from "@/lib/telegram/updates";
import { fakeTelegram, makeVideoBot } from "./helpers";

async function affBot() {
  const bot = await prisma.bot.create({ data: { module: "AFILIADOS", name: "Ofertas", tokenEncrypted: null } });
  await prisma.destination.create({ data: { botId: bot.id, kind: "AFFILIATE", chatId: "-1009999999999", authorized: true } });
  await setAllowedDomains(bot.id, "loja.exemplo.com, amzn.to");
  return bot;
}

describe("afiliados", () => {
  it("importa em lote com domínio autorizado, duplicata e identificação de afiliado", async () => {
    const bot = await affBot();
    const r = await importAffiliateLinks(
      bot.id,
      [
        "https://loja.exemplo.com/p/1?utm_source=x | Fone | R$ 99",
        "https://www.loja.exemplo.com/p/1 | Fone de novo",
        "https://golpe.exemplo.net/p/2 | Outro",
        "http://loja.exemplo.com/p/3 | Sem https",
        "https://amzn.to/abc | Livro",
      ].join("\n"),
    );
    expect(r.map((x) => x.status)).toEqual(["PENDING_REVIEW", "DUPLICATE", "INVALID", "INVALID", "PENDING_REVIEW"]);
    const l = await prisma.affiliateLink.findFirstOrThrow({ where: { domain: "loja.exemplo.com" } });
    expect(composeMessage(l)).toContain("Link de afiliado");
    expect(composeMessage(l)).not.toContain("R$ 99"); // preço não confirmado não sai
    await confirmPrice(l.id);
    const l2 = await prisma.affiliateLink.findUniqueOrThrow({ where: { id: l.id } });
    expect(composeMessage(l2)).toContain("R$ 99");
  });

  it("nada é publicado sem aprovação; aprovado só vai ao canal definido", async () => {
    const bot = await affBot();
    const calls = fakeTelegram(true);
    await importAffiliateLinks(bot.id, "https://loja.exemplo.com/p/9 | Item");
    const now = new Date();
    expect(await processDueAffiliates(now)).toBe(0);
    const l = await prisma.affiliateLink.findFirstOrThrow();
    await approveLink(l.id, new Date(now.getTime() - 1000));
    expect(await processDueAffiliates(now)).toBe(1);
    expect(await processDueAffiliates(now)).toBe(0);
    expect(calls.map((c) => c.params.chat_id)).toEqual(["-1009999999999"]);
  });
});

describe("consultas", () => {
  it("valida CNPJ e mantém o módulo desligado sem aprovação", async () => {
    expect(isValidCnpj("11.222.333/0001-81")).toBe(true);
    expect(isValidCnpj("11.222.333/0001-80")).toBe(false);
    await expect(lookupCnpj("11222333000181", async () => ({}))).rejects.toBeInstanceOf(ModuleDisabledError);
    const h = await prisma.holderAccount.create({ data: { label: "A" } });
    await expect(holderRecords(h.id)).rejects.toBeInstanceOf(ModuleDisabledError);
  });

  it("um titular nunca vê registros de outro", async () => {
    const a = await prisma.holderAccount.create({ data: { label: "A", records: { create: [{ title: "meu", data: { x: 1 } }] } }, include: { records: true } });
    const b = await prisma.holderAccount.create({ data: { label: "B", records: { create: [{ title: "dele", data: { y: 2 } }] } }, include: { records: true } });
    const on = { enabledOverride: true };
    expect((await holderRecords(a.id, on)).map((r) => r.title)).toEqual(["meu"]);
    expect(await holderRecord(a.id, b.records[0].id, on)).toBeNull();
    expect((await holderRecord(b.id, b.records[0].id, on))?.title).toBe("dele");
  });

  it("detecta CPF no chat para recusar sem guardar", async () => {
    expect(containsCpf("meu cpf é 123.456.789-09")).toBe(true);
    expect(containsCpf("12345678909")).toBe(true);
    expect(containsCpf("pedido 12345")).toBe(false);
    const bot = await makeVideoBot();
    const calls = fakeTelegram(true);
    const kind = await handleUpdate(bot.id, { update_id: 1, message: { chat: { id: 7, type: "private" }, from: { id: 7 }, text: "consulta 123.456.789-09" } });
    expect(kind).toBe("cpf_blocked");
    expect(calls[0].params.text).not.toContain("123.456");
    const ser = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x));
    const stored = ser(await prisma.processedUpdate.findMany()) + ser(await prisma.auditLog.findMany());
    expect(stored).not.toContain("123.456.789");
  });
});

describe("webhook", () => {
  it("atualização repetida do Telegram é ignorada", async () => {
    const bot = await makeVideoBot();
    const calls = fakeTelegram(true);
    const u = { update_id: 42, message: { chat: { id: 7, type: "private" }, from: { id: 7 }, text: "/start" } };
    expect(await handleUpdate(bot.id, u)).toBe("start");
    expect(await handleUpdate(bot.id, u)).toBe("duplicate");
    expect(calls).toHaveLength(1);
  });

  it("mensagens em grupos não geram resposta (nada de mensagem não solicitada)", async () => {
    const bot = await makeVideoBot();
    const calls = fakeTelegram(true);
    await handleUpdate(bot.id, { update_id: 5, message: { chat: { id: -100, type: "supergroup" }, from: { id: 7 }, text: "/start" } });
    expect(calls).toHaveLength(0);
  });
});

describe("servidor do Telegram do bot", () => {
  it("troca de servidor zera a verificação e não envia nada", async () => {
    const { prisma } = await import("@/lib/db");
    const { setBotEnvironment } = await import("@/lib/bots");
    const { verifyBot } = await import("@/lib/telegram/verify");
    const { fakeTelegram, makeVideoBot } = await import("./helpers");
    const bot = await makeVideoBot({ vip: false, free: false, test: true });
    const calls = fakeTelegram(false, {
      getMe: () => ({ id: 1, username: "CentralVideosVIPMHBot", can_join_groups: true }),
      getWebhookInfo: () => ({ url: "" }),
      getChat: () => ({ id: -1003333333333, type: "supergroup", title: "Teste" }),
      getChatMember: () => ({ status: "administrator", can_post_messages: true, can_invite_users: true, can_restrict_members: true }),
    });
    const r = await verifyBot(bot.id);
    expect(r.bot?.username).toBe("CentralVideosVIPMHBot");
    expect(calls.every((c) => ["getMe", "getWebhookInfo", "getChat", "getChatMember"].includes(c.method))).toBe(true);
    await setBotEnvironment(bot.id, "PRODUCTION");
    const b = await prisma.bot.findUniqueOrThrow({ where: { id: bot.id }, include: { destinations: true } });
    expect(b.environment).toBe("PRODUCTION");
    expect(b.username).toBeNull();
    expect(b.destinations.every((d) => d.verifiedAt === null)).toBe(true);
  });
});
