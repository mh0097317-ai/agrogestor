// Cliente mínimo da Bot API do Telegram.
// Leitura (getMe, getChat, getChatMember...) é sempre permitida.
// Toda ação que muda algo no Telegram passa pela trava em gate.ts.
import { redact } from "../crypto";

export class TelegramError extends Error {
  // Erro DEFINITIVO: o Telegram respondeu e recusou. Sabemos que nada foi feito.
  constructor(public code: number, public description: string, public retryAfter?: number) {
    super(`Telegram ${code}: ${redact(description)}`);
  }
}

export class TelegramUncertainError extends Error {
  // Resultado DESCONHECIDO (timeout, rede, 5xx): o envio pode ou não ter acontecido.
  constructor(message: string) {
    super(redact(message));
  }
}

export interface TelegramApi {
  call<T = unknown>(method: string, params?: Record<string, unknown> | FormData, opts?: { timeoutMs?: number }): Promise<T>;
}

export function httpTelegramApi(token: string, environment: "TEST" | "PRODUCTION"): TelegramApi {
  const base = `https://api.telegram.org/bot${token}${environment === "TEST" ? "/test" : ""}`;
  return {
    async call<T>(method: string, params?: Record<string, unknown> | FormData, opts?: { timeoutMs?: number }) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), opts?.timeoutMs ?? 20_000);
      let res: Response;
      try {
        const isForm = typeof FormData !== "undefined" && params instanceof FormData;
        res = await fetch(`${base}/${method}`, {
          method: "POST",
          headers: isForm ? undefined : { "content-type": "application/json" },
          body: isForm ? (params as FormData) : JSON.stringify(params ?? {}),
          signal: ctrl.signal,
        });
      } catch (e) {
        throw new TelegramUncertainError(`falha de rede em ${method}: ${(e as Error).message}`);
      } finally {
        clearTimeout(timer);
      }
      let body: { ok: boolean; result?: T; description?: string; error_code?: number; parameters?: { retry_after?: number } };
      try {
        body = await res.json();
      } catch {
        throw new TelegramUncertainError(`resposta ilegível em ${method} (HTTP ${res.status})`);
      }
      if (body.ok) return body.result as T;
      const code = body.error_code ?? res.status;
      if (code >= 500) throw new TelegramUncertainError(`Telegram ${code} em ${method}: ${body.description ?? ""}`);
      throw new TelegramError(code, body.description ?? "erro", body.parameters?.retry_after);
    },
  };
}
