// Leitura centralizada de configuração. Nenhum valor secreto é exportado para o cliente.

export function liveActionsEnabled(): boolean {
  return process.env.TELEGRAM_LIVE_ACTIONS === "true";
}

export function ownerEmail(): string | null {
  const v = process.env.OWNER_EMAIL?.trim().toLowerCase();
  return v ? v : null;
}

export function appUrl(): string {
  return (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");
}

export function consultasFlags() {
  return {
    cnpj: process.env.CONSULTAS_CNPJ_ENABLED === "true",
    titular: process.env.CONSULTAS_TITULAR_ENABLED === "true",
  };
}

export const DEFAULT_VIDEO_SETTINGS = {
  timezone: "America/Sao_Paulo",
  slots: ["12:00", "19:00"],
  freeCount: 3,
  maxFileMB: 50, // limite de upload da Bot API na nuvem do Telegram
  graceMinutes: 30, // atraso tolerado para um horário ainda ser enviado
  allowedMime: ["video/mp4"],
};

export type VideoSettings = typeof DEFAULT_VIDEO_SETTINGS;

export function videoSettings(raw: unknown): VideoSettings {
  const s = (raw && typeof raw === "object" ? raw : {}) as Partial<VideoSettings>;
  return { ...DEFAULT_VIDEO_SETTINGS, ...s };
}
