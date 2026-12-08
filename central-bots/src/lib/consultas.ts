// Consultas. Módulo DESLIGADO por padrão.
// - CNPJ: só dados públicos de empresas (Receita Federal, via fonte aprovada).
// - Área do titular: cada titular vê apenas os próprios registros.
// - Não existe e não deve existir busca de dados de terceiros por CPF.
import { prisma } from "./db";
import { consultasFlags } from "./config";

export function isValidCnpj(raw: string): boolean {
  const c = raw.replace(/\D/g, "");
  if (c.length !== 14 || /^(\d)\1{13}$/.test(c)) return false;
  const calc = (len: number) => {
    const w = len === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const sum = w.reduce((acc, wi, i) => acc + Number(c[i]) * wi, 0);
    const r = sum % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return calc(12) === Number(c[12]) && calc(13) === Number(c[13]);
}

// Detecta algo com cara de CPF (11 dígitos, com ou sem pontuação), para recusar e não guardar.
export function containsCpf(text: string): boolean {
  return /(?<!\d)\d{3}\.?\d{3}\.?\d{3}-?\d{2}(?!\d)/.test(text);
}

export class ModuleDisabledError extends Error {
  constructor(what: string) {
    super(`${what} está desligado: falta fonte e autenticação aprovadas.`);
  }
}

export async function lookupCnpj(raw: string, fetcher: (cnpj: string) => Promise<unknown>) {
  if (!consultasFlags().cnpj) throw new ModuleDisabledError("Consulta de CNPJ");
  if (!isValidCnpj(raw)) throw new Error("CNPJ inválido.");
  return fetcher(raw.replace(/\D/g, ""));
}

// Acesso do titular: o id vem SEMPRE da sessão autenticada do titular, nunca do pedido.
export async function holderRecords(sessionHolderId: string, opts: { enabledOverride?: boolean } = {}) {
  if (!(opts.enabledOverride ?? consultasFlags().titular)) throw new ModuleDisabledError("Área do titular");
  return prisma.holderRecord.findMany({ where: { holderId: sessionHolderId }, orderBy: { createdAt: "desc" } });
}

export async function holderRecord(sessionHolderId: string, recordId: string, opts: { enabledOverride?: boolean } = {}) {
  if (!(opts.enabledOverride ?? consultasFlags().titular)) throw new ModuleDisabledError("Área do titular");
  // findFirst com os dois filtros: registro de outro titular simplesmente "não existe".
  return prisma.holderRecord.findFirst({ where: { id: recordId, holderId: sessionHolderId } });
}
