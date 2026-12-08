"use server";

// Todas as ações do painel. Cada uma começa com requireOwner(): sem sessão válida, nada roda.
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import type { BotModule, DestinationKind } from "@prisma/client";
import { requireOwner } from "@/lib/session";
import { redact } from "@/lib/crypto";
import * as bots from "@/lib/bots";
import * as videos from "@/lib/videos/service";
import * as single from "@/lib/videos/single-test";
import * as priv from "@/lib/videos/private";
import * as cnpj from "@/lib/cnpj/service";
import * as vip from "@/lib/vip/service";
import * as aff from "@/lib/affiliates";
import { verifyBot } from "@/lib/telegram/verify";
import { pollUpdates } from "@/lib/telegram/poll";
import type { DriveFile } from "@/lib/drive";

async function run(back: string, fn: () => Promise<string | void>) {
  await requireOwner();
  let msg: string;
  try {
    msg = (await fn()) || "Feito.";
  } catch (e) {
    const m = redact((e as Error).message || "Erro");
    redirect(`${back}${back.includes("?") ? "&" : "?"}erro=${encodeURIComponent(m.slice(0, 300))}`);
  }
  revalidatePath("/", "layout");
  redirect(`${back}${back.includes("?") ? "&" : "?"}ok=${encodeURIComponent(msg)}`);
}

const s = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

// ─────────── Bots ───────────

export async function createBotAction(f: FormData) {
  let id = "";
  await requireOwner();
  const module = s(f, "module") as BotModule;
  if (!["VIDEOS", "AFILIADOS", "CONSULTAS"].includes(module)) redirect("/bots?erro=M%C3%B3dulo%20inv%C3%A1lido");
  const name = s(f, "name") || "Bot";
  const env = s(f, "environment") === "PRODUCTION" ? "PRODUCTION" : "TEST";
  id = (await bots.createBot(module, name, env)).id;
  redirect(`/bots/${id}?ok=Bot%20criado`);
}

export async function setTokenAction(f: FormData) {
  const id = s(f, "botId");
  await run(`/bots/${id}`, async () => {
    await bots.setBotToken(id, s(f, "token"));
    return "Token salvo cifrado no servidor. Agora toque em Verificar.";
  });
}

export async function verifyBotAction(f: FormData) {
  const id = s(f, "botId");
  await run(`/bots/${id}`, async () => {
    const r = await verifyBot(id);
    const who = r.bot?.username ? `Telegram respondeu @${r.bot.username}. ` : "";
    return r.ok ? `${who}Bot e destinos conferidos (nenhuma mensagem enviada).` : `${who}Verificação com pendências: ${r.error ?? "veja as permissões abaixo"}`;
  });
}

export async function botEnvironmentAction(f: FormData) {
  const id = s(f, "botId");
  await run(`/bots/${id}`, async () => {
    const env = s(f, "environment") === "TEST" ? "TEST" : "PRODUCTION";
    await bots.setBotEnvironment(id, env);
    return env === "PRODUCTION" ? "Servidor principal do Telegram selecionado. Verifique de novo." : "Servidor de testes do Telegram selecionado. Verifique de novo.";
  });
}

export async function pollUpdatesAction(f: FormData) {
  const id = s(f, "botId");
  await run(`/bots/${id}`, async () => {
    const r = await pollUpdates(id);
    const resumo = Object.entries(r.kinds).map(([k, n]) => `${k}: ${n}`).join(", ");
    if (r.error) throw new Error(`Recebi ${r.read}, parei num erro: ${r.error}`);
    return r.read ? `${r.read} mensagem(ns) recebida(s) e tratada(s) (${resumo}).` : "Nenhuma mensagem nova.";
  });
}

export async function pauseBotAction(f: FormData) {
  const id = s(f, "botId");
  const paused = s(f, "paused") === "1";
  await run(s(f, "back") || `/bots/${id}`, async () => {
    await bots.setBotPaused(id, paused);
    return paused ? "Bot pausado." : "Bot retomado.";
  });
}

export async function addDestinationAction(f: FormData) {
  const id = s(f, "botId");
  await run(`/bots/${id}`, async () => {
    await bots.addDestination(id, s(f, "kind") as DestinationKind, s(f, "chatId"));
    return "Destino cadastrado. Autorize e verifique.";
  });
}

export async function authorizeDestinationAction(f: FormData) {
  const id = s(f, "botId");
  await run(`/bots/${id}`, async () => {
    await bots.setDestinationAuthorized(s(f, "destinationId"), s(f, "authorized") === "1");
  });
}

export async function removeDestinationAction(f: FormData) {
  const id = s(f, "botId");
  await run(`/bots/${id}`, async () => {
    await bots.removeDestination(s(f, "destinationId"));
    return "Destino removido.";
  });
}

export async function slotsAction(f: FormData) {
  const id = s(f, "botId");
  await run(`/bots/${id}`, async () => {
    await bots.updateVideoSettings(id, { slots: s(f, "slots").split(/[\s,]+/).filter(Boolean) });
    await videos.rebuildSchedule(id);
    return "Horários atualizados e fila reorganizada.";
  });
}

export async function webhookAction(f: FormData) {
  const id = s(f, "botId");
  await run(`/bots/${id}`, async () => {
    const r = await bots.enableWebhook(id);
    return r.simulated ? "Modo seguro: webhook NÃO foi ativado (simulado)." : "Webhook ativado.";
  });
}

// ─────────── Vídeos ───────────

export async function importDriveAction(f: FormData) {
  await requireOwner();
  let batchId = "";
  try {
    batchId = (await videos.importFromDrive(s(f, "botId"), s(f, "folderId"), s(f, "label") || "Lote do Drive")).id;
  } catch (e) {
    redirect(`/videos?erro=${encodeURIComponent(redact((e as Error).message))}`);
  }
  redirect(`/videos/lote/${batchId}`);
}

export async function importManifestAction(f: FormData) {
  await requireOwner();
  let batchId = "";
  try {
    const parsed = JSON.parse(s(f, "manifest")) as DriveFile[];
    if (!Array.isArray(parsed) || parsed.length > 500) throw new Error("Envie uma lista JSON (até 500 itens).");
    const files = parsed.map((p, i) => ({
      id: String(p.id ?? `manual-${i}`),
      name: String(p.name ?? `arquivo-${i}`),
      mimeType: String(p.mimeType ?? ""),
      size: p.size != null ? String(p.size) : undefined,
      md5Checksum: p.md5Checksum ? String(p.md5Checksum) : undefined,
      canDownload: p.canDownload !== false,
      commercialLicense: !!p.commercialLicense,
    }));
    batchId = (await videos.importFiles(s(f, "botId"), files, { source: "manifest", label: s(f, "label") || "Lista de teste" })).id;
  } catch (e) {
    redirect(`/videos?erro=${encodeURIComponent((e as Error).message)}`);
  }
  redirect(`/videos/lote/${batchId}`);
}

export async function approveBatchAction(f: FormData) {
  const id = s(f, "batchId");
  await run(`/videos/lote/${id}`, async () => {
    await videos.approveBatch(id, { commercialAttested: f.get("attest") === "on", excludeVideoIds: f.getAll("exclude").map(String) });
    return "Lote aprovado e agendado nos horários livres.";
  });
}

export async function rejectBatchAction(f: FormData) {
  const id = s(f, "batchId");
  await run(`/videos/lote/${id}`, async () => {
    await videos.rejectBatch(id);
    return "Lote descartado.";
  });
}

export async function pauseBatchAction(f: FormData) {
  const id = s(f, "batchId");
  await run(`/videos/lote/${id}`, async () => {
    await videos.setBatchPaused(id, s(f, "paused") === "1");
  });
}

export async function moveVideoAction(f: FormData) {
  await run("/videos", async () => {
    await videos.moveVideo(s(f, "videoId"), s(f, "dir") === "up" ? "up" : "down");
    return "Fila reordenada.";
  });
}

export async function pauseVideoAction(f: FormData) {
  await run("/videos", async () => {
    await videos.setVideoPaused(s(f, "videoId"), s(f, "paused") === "1");
  });
}

export async function resolvePostAction(f: FormData) {
  await run("/videos", async () => {
    const r = s(f, "resolution") as "confirm_sent" | "requeue" | "drop";
    await videos.resolvePost(s(f, "postId"), r);
    return r === "requeue" ? "Vídeo voltou para a fila." : "Revisão registrada.";
  });
}

export async function fetchTestClipsAction(f: FormData) {
  await run("/videos", async () => {
    const r = await single.fetchOwnerClips(s(f, "botId"));
    return r.added ? `${r.added} vídeo(s) seu(s) encontrado(s). Nada foi enviado.` : "Nenhum vídeo novo seu no privado do bot. Nada foi enviado.";
  });
}

export async function sendTestClipAction(f: FormData) {
  await run("/videos", async () => {
    const r = await single.sendSingleTestClip(s(f, "clipId"), { confirm: f.get("confirm") === "on" });
    return r === "simulado"
      ? "Envio único desligado no servidor: registrado como SIMULADO, nada saiu."
      : "Vídeo enviado ao grupo de TESTE. O envio único deste grupo foi usado.";
  });
}

// ─────────── Vídeos no privado (3 grátis) ───────────

export async function addLibraryAction(f: FormData) {
  await run("/videos", async () => {
    await priv.addToLibrary(s(f, "clipId"));
    return "Vídeo adicionado à biblioteca. Nada foi enviado.";
  });
}

export async function libraryActiveAction(f: FormData) {
  await run("/videos", async () => {
    const on = s(f, "active") === "1";
    await priv.setLibraryActive(s(f, "videoId"), on);
    return on ? "Vídeo reativado." : "Vídeo pausado: não será entregue.";
  });
}

export async function libraryMoveAction(f: FormData) {
  await run("/videos", async () => {
    await priv.moveLibraryVideo(s(f, "videoId"), s(f, "dir") === "up" ? "up" : "down");
  });
}

// ─────────── Consultas (CNPJ) ───────────

export async function cnpjPlanAction(f: FormData) {
  await run("/consultas", async () => {
    const price = s(f, "priceStars");
    await cnpj.setCreditPlan(s(f, "botId"), {
      priceStars: price ? Number(price) : null,
      packSize: Number(s(f, "packSize")),
      freeCount: Number(s(f, "freeCount")),
    });
    return price ? "Plano salvo." : "Plano salvo sem preço: venda fechada.";
  });
}

// ─────────── VIP ───────────

export async function priceAction(f: FormData) {
  await run("/vip", async () => {
    const v = s(f, "price");
    await vip.setPrice(v ? Number(v) : null);
    return v ? "Preço salvo." : "Preço removido: vendas fechadas.";
  });
}

export async function refundAction(f: FormData) {
  await run("/vip", async () => {
    if (f.get("confirm") !== "on") throw new Error("Marque a confirmação do reembolso.");
    await vip.refundOrder(s(f, "orderId"));
    return "Reembolso registrado.";
  });
}

export async function retryNotificationAction(f: FormData) {
  await run("/vip", async () => {
    await vip.retryNotification(s(f, "outboxId"));
    return "Aviso volta a ser enviado no próximo ciclo.";
  });
}

// ─────────── Afiliados ───────────

export async function domainsAction(f: FormData) {
  await run("/afiliados", async () => {
    const d = await bots.setAllowedDomains(s(f, "botId"), s(f, "domains"));
    return `${d.length} domínio(s) autorizado(s).`;
  });
}

export async function importLinksAction(f: FormData) {
  await run("/afiliados", async () => {
    const r = await aff.importAffiliateLinks(s(f, "botId"), s(f, "lines"));
    const ok = r.filter((x) => x.status === "PENDING_REVIEW").length;
    return `${r.length} linha(s): ${ok} para revisar, ${r.length - ok} recusada(s)/duplicada(s).`;
  });
}

export async function approveLinkAction(f: FormData) {
  await run("/afiliados", async () => {
    const when = s(f, "when");
    const at = when ? new Date(`${when}:00-03:00`) : null;
    if (at && Number.isNaN(at.getTime())) throw new Error("Data inválida.");
    await aff.approveLink(s(f, "linkId"), at);
    return at ? "Aprovado e agendado." : "Aprovado (sem horário).";
  });
}

export async function confirmPriceAction(f: FormData) {
  await run("/afiliados", async () => {
    await aff.confirmPrice(s(f, "linkId"));
    return "Preço marcado como conferido hoje.";
  });
}

export async function pauseLinkAction(f: FormData) {
  await run("/afiliados", async () => {
    await aff.setLinkPaused(s(f, "linkId"), s(f, "paused") === "1");
  });
}
