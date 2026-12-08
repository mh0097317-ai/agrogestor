// Receber mensagens sem webhook (getUpdates), acionado pelo dono no painel.
// Serve para testar com a porta do painel PRIVADA (ex.: Codespaces), onde o Telegram não alcança o webhook.
// Cada mensagem passa pelo mesmo tratamento do webhook (handleUpdate, que ignora repetidas).
// Respostas e cobranças continuam passando por act(): com o Modo seguro ligado, nada sai de verdade.
import { prisma } from "../db";
import { readApi } from "./gate";
import { TelegramError } from "./api";
import { handleUpdate } from "./updates";
import { redact } from "../crypto";

export async function pollUpdates(botId: string) {
  const bot = await prisma.bot.findUniqueOrThrow({ where: { id: botId } });
  if (!bot.tokenEncrypted) throw new Error("Bot sem token configurado.");
  const api = readApi(bot);
  let updates: { update_id: number }[];
  try {
    updates = await api.call("getUpdates", { timeout: 0, limit: 100, allowed_updates: ["message", "pre_checkout_query", "chat_join_request"] });
  } catch (e) {
    if (e instanceof TelegramError && /webhook/i.test(e.message)) throw new Error("Este bot tem webhook ativo no Telegram. Desligue o webhook na página do bot para receber por aqui.");
    throw e;
  }
  const kinds: Record<string, number> = {};
  let lastOk: number | null = null;
  let error: string | null = null;
  for (const u of updates) {
    try {
      const k = await handleUpdate(botId, u);
      kinds[k] = (kinds[k] ?? 0) + 1;
      lastOk = u.update_id;
    } catch (e) {
      error = redact((e as Error).message).slice(0, 200);
      break; // não confirma daqui em diante: tenta de novo no próximo clique
    }
  }
  if (lastOk !== null) await api.call("getUpdates", { offset: lastOk + 1, timeout: 0, limit: 1 });
  return { read: updates.length, kinds, error };
}
