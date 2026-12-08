import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { createOwner, createResetToken, login, resetPassword, revokeSession, validateSession } from "@/lib/auth-core";

const PW = "senha-forte-123";

describe("login do proprietário", () => {
  it("não existe senha padrão nem cadastro público: sem conta criada ninguém entra", async () => {
    expect(await prisma.adminUser.count()).toBe(0);
    const r = await login("dono@teste.local", "admin");
    expect(r.ok).toBe(false);
  });

  it("só o e-mail de OWNER_EMAIL pode ser criado e senha fraca é recusada", async () => {
    await expect(createOwner("outro@teste.local", PW)).rejects.toThrow();
    await expect(createOwner("dono@teste.local", "curta1")).rejects.toThrow();
    await createOwner("Dono@Teste.local", PW);
    await expect(createOwner("dono@teste.local", PW)).rejects.toThrow(/já existe/);
  });

  it("login correto cria sessão válida; senha errada não", async () => {
    await createOwner("dono@teste.local", PW);
    expect((await login("dono@teste.local", "errada-123456")).ok).toBe(false);
    const r = await login("dono@teste.local", PW, { ip: "1.1.1.1" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const owner = await validateSession(r.token);
    expect(owner?.email).toBe("dono@teste.local");
    // o token puro não é gravado no banco
    const s = await prisma.adminSession.findFirst();
    expect(s?.tokenHash).not.toBe(r.token);
  });

  it("bloqueia após 5 tentativas erradas", async () => {
    await createOwner("dono@teste.local", PW);
    for (let i = 0; i < 5; i++) await login("dono@teste.local", "errada-123456", { ip: "2.2.2.2" });
    const r = await login("dono@teste.local", PW, { ip: "2.2.2.2" });
    expect(r).toEqual({ ok: false, reason: "locked" });
  });

  it("sessão revogada, expirada, inventada ou de e-mail que deixou de ser o dono é recusada", async () => {
    await createOwner("dono@teste.local", PW);
    const r = await login("dono@teste.local", PW);
    if (!r.ok) throw new Error();
    expect(await validateSession("token-inventado-qualquer-1234567890")).toBeNull();
    expect(await validateSession(r.token, new Date(Date.now() + 8 * 24 * 3600e3))).toBeNull();
    process.env.OWNER_EMAIL = "novo@teste.local";
    expect(await validateSession(r.token)).toBeNull();
    process.env.OWNER_EMAIL = "dono@teste.local";
    await revokeSession(r.token);
    expect(await validateSession(r.token)).toBeNull();
  });

  it("recuperação: token de uso único, expira e derruba sessões antigas", async () => {
    await createOwner("dono@teste.local", PW);
    const s = await login("dono@teste.local", PW);
    expect(await createResetToken("estranho@teste.local")).toBeNull();
    const t = await createResetToken("dono@teste.local");
    expect(t).not.toBeNull();
    const r = await resetPassword(t!.token, "nova-senha-456789");
    expect(r.ok).toBe(true);
    expect((await resetPassword(t!.token, "outra-senha-456789")).ok).toBe(false);
    if (s.ok) expect(await validateSession(s.token)).toBeNull();
    expect((await login("dono@teste.local", "nova-senha-456789")).ok).toBe(true);
    const t2 = await createResetToken("dono@teste.local");
    expect((await resetPassword(t2!.token, "x-senha-4567890", new Date(Date.now() + 31 * 60e3))).ok).toBe(false);
  });
});
