import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from "node:crypto";

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

// Aceita 32 bytes em base64 OU uma frase-senha longa (>= 32 caracteres, ex.: senha forte
// sugerida pelo iPhone), convertida em 32 bytes por SHA-256. Guarde o valor: trocar a chave
// torna ilegíveis os tokens já salvos.
function key(): Buffer {
  const raw = process.env.APP_ENCRYPTION_KEY?.trim();
  if (!raw) throw new Error("APP_ENCRYPTION_KEY não configurada");
  if (/^[A-Za-z0-9+/]{43}=$/.test(raw)) return Buffer.from(raw, "base64");
  if (raw.length >= 32) return createHash("sha256").update(raw, "utf8").digest();
  throw new Error("APP_ENCRYPTION_KEY curta demais: use pelo menos 32 caracteres.");
}

// AES-256-GCM: v1.<iv>.<tag>.<dados>
export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ["v1", iv.toString("base64url"), tag.toString("base64url"), data.toString("base64url")].join(".");
}

export function decryptSecret(box: string): string {
  const [v, iv, tag, data] = box.split(".");
  if (v !== "v1" || !iv || !tag || !data) throw new Error("segredo em formato inválido");
  const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
}

// Remove qualquer coisa parecida com token de bot de mensagens que vão para log/tela.
export function redact(text: string): string {
  return text
    .replace(/bot\d{5,}:[A-Za-z0-9_-]{20,}/g, "bot<redigido>")
    .replace(/\b\d{5,}:[A-Za-z0-9_-]{30,}\b/g, "<token-redigido>");
}
