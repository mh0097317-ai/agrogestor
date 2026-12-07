import { describe, expect, it } from "vitest";
import { decryptSecret, encryptSecret, redact } from "@/lib/crypto";

describe("cifra de segredos", () => {
  it("aceita chave base64 de 32 bytes e frase-senha longa; recusa chave curta", () => {
    const original = process.env.APP_ENCRYPTION_KEY;
    for (const k of [original!, "abcd-EFGH-1234-ijkl-MNOP-5678-qrst-UVWX"]) {
      process.env.APP_ENCRYPTION_KEY = k;
      expect(decryptSecret(encryptSecret("123456:segredo"))).toBe("123456:segredo");
    }
    process.env.APP_ENCRYPTION_KEY = "curta-demais";
    expect(() => encryptSecret("x")).toThrow(/32 caracteres/);
    process.env.APP_ENCRYPTION_KEY = original;
  });

  it("chave diferente não abre o segredo", () => {
    const box = encryptSecret("123456:segredo");
    const original = process.env.APP_ENCRYPTION_KEY;
    process.env.APP_ENCRYPTION_KEY = "outra-frase-senha-bem-comprida-0123456789";
    expect(() => decryptSecret(box)).toThrow();
    process.env.APP_ENCRYPTION_KEY = original;
  });

  it("remove token de bot de mensagens de erro", () => {
    expect(redact("falha em https://api.telegram.org/bot123456789:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/sendVideo")).not.toMatch(/AAAAAAAA/);
  });
});
