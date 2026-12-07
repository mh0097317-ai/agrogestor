"use server";

import { redirect } from "next/navigation";
import { createOwner, createResetToken, login, resetPassword, revokeSession } from "@/lib/auth-core";
import { clearSessionCookie, clientInfo, setSessionCookie, SESSION_COOKIE } from "@/lib/session";
import { cookies } from "next/headers";
import { deliverResetLink } from "@/lib/notify/reset";
import { prisma } from "@/lib/db";
import { safeEqual } from "@/lib/crypto";
import { audit } from "@/lib/audit";

export type FormState = { error?: string; ok?: string } | undefined;

export async function loginAction(_: FormState, form: FormData): Promise<FormState> {
  const email = String(form.get("email") ?? "");
  const password = String(form.get("password") ?? "");
  if (!email || !password) return { error: "Informe e-mail e senha." };
  const info = await clientInfo();
  const r = await login(email, password, info);
  if (!r.ok) {
    return { error: r.reason === "locked" ? "Muitas tentativas. Aguarde 15 minutos e tente de novo." : "E-mail ou senha incorretos." };
  }
  await setSessionCookie(r.token, r.expiresAt);
  await audit("owner", "auth.login", undefined, { ip: info.ip });
  redirect("/");
}

export async function logoutAction() {
  const jar = await cookies();
  const t = jar.get(SESSION_COOKIE)?.value;
  if (t) await revokeSession(t);
  await clearSessionCookie();
  redirect("/login");
}

export async function requestResetAction(_: FormState, form: FormData): Promise<FormState> {
  const email = String(form.get("email") ?? "");
  const t = await createResetToken(email);
  if (t) await deliverResetLink(t.email, t.token);
  // Sempre a mesma resposta: não revela se o e-mail existe.
  return { ok: "Se o e-mail for o do proprietário, enviamos um link válido por 30 minutos pelos canais de recuperação configurados." };
}

export async function resetPasswordAction(_: FormState, form: FormData): Promise<FormState> {
  const token = String(form.get("token") ?? "");
  const pw = String(form.get("password") ?? "");
  if (pw !== String(form.get("confirm") ?? "")) return { error: "As senhas não conferem." };
  const r = await resetPassword(token, pw);
  if (!r.ok) return { error: r.message };
  redirect("/login?ok=senha");
}

export async function firstAccessAction(_: FormState, form: FormData): Promise<FormState> {
  const code = String(form.get("code") ?? "");
  const expected = process.env.SETUP_CODE ?? "";
  if ((await prisma.adminUser.count()) > 0) return { error: "Primeiro acesso já concluído." };
  if (expected.length < 16 || !safeEqual(code, expected)) return { error: "Código de configuração inválido." };
  const pw = String(form.get("password") ?? "");
  if (pw !== String(form.get("confirm") ?? "")) return { error: "As senhas não conferem." };
  try {
    await createOwner(String(form.get("email") ?? ""), pw);
  } catch (e) {
    return { error: (e as Error).message };
  }
  await audit("owner", "auth.first_access");
  redirect("/login?ok=conta");
}
