// Regras de autenticação sem dependência do Next (testáveis diretamente).
import bcrypt from "bcryptjs";
import { prisma } from "./db";
import { ownerEmail } from "./config";
import { randomToken, sha256, safeEqual } from "./crypto";

export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const SESSION_IDLE_MS = 24 * 60 * 60 * 1000;
export const RESET_TTL_MS = 30 * 60 * 1000;
const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILS_PER_EMAIL = 5;
const MAX_FAILS_PER_IP = 20;
// Hash fixo usado quando o e-mail não existe, para o tempo de resposta não revelar contas.
const DUMMY_HASH = "$2b$12$s.QI0repXJH.MR98zgBOleKv.01HXsZ7d9x.fod3rBcnCvBDAtW4y";

export const PASSWORD_RULE =
  "Use pelo menos 12 caracteres, com letras e números.";

export function passwordOk(pw: string): boolean {
  return pw.length >= 12 && /[A-Za-z]/.test(pw) && /\d/.test(pw);
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

async function recentFailures(key: string, now: Date): Promise<number> {
  return prisma.loginAttempt.count({
    where: { key, success: false, createdAt: { gte: new Date(now.getTime() - WINDOW_MS) } },
  });
}

export type LoginResult =
  | { ok: true; token: string; expiresAt: Date }
  | { ok: false; reason: "invalid" | "locked" | "not_allowed" };

export async function login(
  emailRaw: string,
  password: string,
  ctx: { ip?: string; userAgent?: string; now?: Date } = {},
): Promise<LoginResult> {
  const now = ctx.now ?? new Date();
  const email = normalizeEmail(emailRaw);
  const emailKey = `email:${email}`;
  const ipKey = `ip:${ctx.ip ?? "?"}`;

  if ((await recentFailures(emailKey, now)) >= MAX_FAILS_PER_EMAIL || (await recentFailures(ipKey, now)) >= MAX_FAILS_PER_IP) {
    return { ok: false, reason: "locked" };
  }

  const user = await prisma.adminUser.findUnique({ where: { email } });
  const valid = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
  const owner = ownerEmail();
  const allowed = !!user && !!owner && safeEqual(owner, email);

  if (!user || !valid || !allowed) {
    await prisma.loginAttempt.createMany({
      data: [
        { key: emailKey, success: false, createdAt: now },
        { key: ipKey, success: false, createdAt: now },
      ],
    });
    return { ok: false, reason: user && valid && !allowed ? "not_allowed" : "invalid" };
  }

  await prisma.loginAttempt.create({ data: { key: emailKey, success: true, createdAt: now } });
  const token = randomToken();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
  await prisma.adminSession.create({
    data: { tokenHash: sha256(token), userId: user.id, expiresAt, createdAt: now, lastSeenAt: now, userAgent: ctx.userAgent?.slice(0, 200) },
  });
  return { ok: true, token, expiresAt };
}

export type Owner = { userId: string; email: string; sessionId: string };

export async function validateSession(token: string | undefined | null, now = new Date()): Promise<Owner | null> {
  if (!token || token.length < 20 || token.length > 200) return null;
  const session = await prisma.adminSession.findUnique({
    where: { tokenHash: sha256(token) },
    include: { user: true },
  });
  if (!session || session.revokedAt || session.expiresAt <= now) return null;
  if (now.getTime() - session.lastSeenAt.getTime() > SESSION_IDLE_MS) return null;
  const owner = ownerEmail();
  if (!owner || !safeEqual(owner, session.user.email)) return null;
  if (now.getTime() - session.lastSeenAt.getTime() > 5 * 60 * 1000) {
    await prisma.adminSession.update({ where: { id: session.id }, data: { lastSeenAt: now } });
  }
  return { userId: session.userId, email: session.user.email, sessionId: session.id };
}

export async function revokeSession(token: string) {
  await prisma.adminSession.updateMany({ where: { tokenHash: sha256(token), revokedAt: null }, data: { revokedAt: new Date() } });
}

export async function createOwner(emailRaw: string, password: string) {
  const email = normalizeEmail(emailRaw);
  const owner = ownerEmail();
  if (!owner || owner !== email) throw new Error("O e-mail precisa ser o mesmo de OWNER_EMAIL.");
  if (!passwordOk(password)) throw new Error(PASSWORD_RULE);
  if ((await prisma.adminUser.count()) > 0) throw new Error("A conta do proprietário já existe.");
  const passwordHash = await bcrypt.hash(password, 12);
  return prisma.adminUser.create({ data: { email, passwordHash } });
}

// Gera o token de recuperação. Devolve null se o e-mail não for o do proprietário
// (quem chama responde sempre a mesma mensagem genérica).
export async function createResetToken(emailRaw: string, now = new Date()): Promise<{ token: string; email: string } | null> {
  const email = normalizeEmail(emailRaw);
  const user = await prisma.adminUser.findUnique({ where: { email } });
  if (!user || ownerEmail() !== email) return null;
  const recent = await prisma.passwordResetToken.count({
    where: { userId: user.id, createdAt: { gte: new Date(now.getTime() - 60 * 60 * 1000) } },
  });
  if (recent >= 3) return null;
  const token = randomToken();
  await prisma.passwordResetToken.create({
    data: { tokenHash: sha256(token), userId: user.id, expiresAt: new Date(now.getTime() + RESET_TTL_MS), createdAt: now },
  });
  return { token, email };
}

export async function resetPassword(token: string, newPassword: string, now = new Date()): Promise<{ ok: boolean; message: string }> {
  if (!passwordOk(newPassword)) return { ok: false, message: PASSWORD_RULE };
  const row = await prisma.passwordResetToken.findUnique({ where: { tokenHash: sha256(token) } });
  if (!row || row.usedAt || row.expiresAt <= now) return { ok: false, message: "Link inválido ou expirado. Peça um novo." };
  const passwordHash = await bcrypt.hash(newPassword, 12);
  await prisma.$transaction([
    prisma.passwordResetToken.update({ where: { id: row.id }, data: { usedAt: now } }),
    prisma.adminUser.update({ where: { id: row.userId }, data: { passwordHash } }),
    prisma.adminSession.updateMany({ where: { userId: row.userId, revokedAt: null }, data: { revokedAt: now } }),
  ]);
  return { ok: true, message: "Senha alterada. Entre com a nova senha." };
}

export async function setPasswordDirect(emailRaw: string, newPassword: string) {
  if (!passwordOk(newPassword)) throw new Error(PASSWORD_RULE);
  const email = normalizeEmail(emailRaw);
  const passwordHash = await bcrypt.hash(newPassword, 12);
  const user = await prisma.adminUser.update({ where: { email }, data: { passwordHash } });
  await prisma.adminSession.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
}
