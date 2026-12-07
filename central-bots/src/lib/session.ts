import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { validateSession, type Owner } from "./auth-core";

export const SESSION_COOKIE = "cb_session";

export async function currentOwner(): Promise<Owner | null> {
  const jar = await cookies();
  return validateSession(jar.get(SESSION_COOKIE)?.value);
}

// Usar no início de TODA página, ação e rota protegida. A checagem do proxy é só otimista.
export async function requireOwner(): Promise<Owner> {
  const owner = await currentOwner();
  if (!owner) redirect("/login");
  return owner;
}

export async function setSessionCookie(token: string, expiresAt: Date) {
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

export async function clearSessionCookie() {
  (await cookies()).delete(SESSION_COOKIE);
}

export async function clientInfo() {
  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "local";
  return { ip, userAgent: h.get("user-agent") ?? undefined };
}
