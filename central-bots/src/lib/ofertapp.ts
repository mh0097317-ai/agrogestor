// Leitura do OfertApp (bot de afiliados que já está no ar). SOMENTE LEITURA:
// a Central só faz GET /health e GET /api/stats. Nunca publica, aprova ou envia nada lá.
// A chave fica só no servidor (OFERTAPP_API_KEY) e nunca aparece na tela ou nos logs.
import "server-only";
import { redact } from "./crypto";

export type OfertAppStatus =
  | { configured: false }
  | {
      configured: true;
      host: string;
      health: { ok: boolean; revision?: string; scheduler?: boolean; error?: string };
      stats?: { users: number; newToday: number; activeToday: number; leads: number; offers: number };
      statsError?: string;
    };

type Fetcher = (url: string, init: RequestInit) => Promise<Response>;
let fetcher: Fetcher = (u, i) => fetch(u, i);
export function __setOfertAppFetcher(f: Fetcher | null) {
  fetcher = f ?? ((u, i) => fetch(u, i));
}

function baseUrl(): URL | null {
  const raw = process.env.OFERTAPP_URL?.trim();
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" && u.hostname !== "localhost") return null;
    return u;
  } catch {
    return null;
  }
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

export async function ofertAppStatus(): Promise<OfertAppStatus> {
  const base = baseUrl();
  if (!base) return { configured: false };
  const get = (path: string, headers: Record<string, string> = {}) =>
    fetcher(new URL(path, base).toString(), { method: "GET", headers, signal: AbortSignal.timeout(8000), cache: "no-store" });
  const out: Extract<OfertAppStatus, { configured: true }> = { configured: true, host: base.host, health: { ok: false } };

  try {
    const r = await get("/health");
    const d = (await r.json().catch(() => ({}))) as Record<string, unknown>;
    out.health = r.ok
      ? { ok: d.status === "ok", revision: typeof d.revision === "string" ? d.revision.slice(0, 12) : undefined, scheduler: d.scheduler_running === true }
      : { ok: false, error: `HTTP ${r.status}` };
  } catch (e) {
    out.health = { ok: false, error: redact((e as Error).message).slice(0, 120) };
  }

  const key = process.env.OFERTAPP_API_KEY?.trim();
  if (!key) {
    out.statsError = "OFERTAPP_API_KEY não configurada no servidor.";
    return out;
  }
  try {
    const r = await get("/api/stats", { "X-API-Key": key });
    if (!r.ok) {
      out.statsError = r.status === 401 ? "Chave recusada pelo OfertApp." : `HTTP ${r.status}`;
      return out;
    }
    const d = (await r.json()) as { users?: Record<string, unknown>; leads?: unknown; offers?: unknown };
    out.stats = { users: num(d.users?.total), newToday: num(d.users?.new_today), activeToday: num(d.users?.active_today), leads: num(d.leads), offers: num(d.offers) };
  } catch (e) {
    out.statsError = redact((e as Error).message).replaceAll(key, "***").slice(0, 120);
  }
  return out;
}
