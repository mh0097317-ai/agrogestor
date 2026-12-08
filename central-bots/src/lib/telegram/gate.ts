// Trava de segurança: com TELEGRAM_LIVE_ACTIONS != "true", nenhuma ação chega ao Telegram.
// O resultado volta como { simulated: true } e quem chamou registra como SIMULADO.
import type { Bot } from "@prisma/client";
import { liveActionsEnabled } from "../config";
import { decryptSecret } from "../crypto";
import { httpTelegramApi, type TelegramApi } from "./api";

export type GateResult<T> = { simulated: true; method: string } | { simulated: false; result: T };

type Factory = (bot: Pick<Bot, "id" | "tokenEncrypted" | "environment">) => TelegramApi;

let factory: Factory = (bot) => {
  if (!bot.tokenEncrypted) throw new Error("bot sem token configurado");
  return httpTelegramApi(decryptSecret(bot.tokenEncrypted), bot.environment);
};
let liveOverride: boolean | null = null;

// Usado pelos testes: troca o cliente HTTP por um falso e força o modo real/simulado.
export function __setTelegramFactory(f: Factory | null, live: boolean | null = null) {
  factory = f ?? ((bot) => httpTelegramApi(decryptSecret(bot.tokenEncrypted!), bot.environment));
  liveOverride = live;
}

export function isLive(): boolean {
  return liveOverride ?? liveActionsEnabled();
}

export function readApi(bot: Pick<Bot, "id" | "tokenEncrypted" | "environment">): TelegramApi {
  return factory(bot);
}

export const MUTATING_METHODS = new Set([
  "sendMessage", "sendVideo", "sendDocument", "sendInvoice", "createChatInviteLink", "revokeChatInviteLink",
  "approveChatJoinRequest", "declineChatJoinRequest", "banChatMember", "unbanChatMember",
  "refundStarPayment", "answerPreCheckoutQuery", "setWebhook", "deleteWebhook", "pinChatMessage",
]);

export async function act<T>(
  bot: Pick<Bot, "id" | "tokenEncrypted" | "environment">,
  method: string,
  params: Record<string, unknown> | FormData,
  opts?: { timeoutMs?: number },
): Promise<GateResult<T>> {
  if (!isLive()) return { simulated: true, method };
  const result = await factory(bot).call<T>(method, params, opts);
  return { simulated: false, result };
}

// ─────────── Envio único de validação ───────────
// Liberado SÓ por TELEGRAM_SINGLE_TEST_SEND=true e SÓ para sendVideo chamado por
// lib/videos/single-test.ts. Não altera isLive(): cobrança, convites, fila e avisos seguem simulados.
let singleOverride: boolean | null = null;
export function __setSingleTestSend(v: boolean | null) {
  singleOverride = v;
}
export function singleTestSendEnabled(): boolean {
  return singleOverride ?? process.env.TELEGRAM_SINGLE_TEST_SEND === "true";
}
export async function actSingleTestVideo(
  bot: Pick<Bot, "id" | "tokenEncrypted" | "environment">,
  params: { chat_id: string; video: string },
): Promise<GateResult<{ message_id: number }>> {
  if (!singleTestSendEnabled()) return { simulated: true, method: "sendVideo" };
  const result = await factory(bot).call<{ message_id: number }>("sendVideo", { ...params, supports_streaming: true }, { timeoutMs: 60_000 });
  return { simulated: false, result };
}
