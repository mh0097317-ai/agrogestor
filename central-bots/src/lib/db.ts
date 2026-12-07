import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

// Prisma sem motor nativo (engineType "client") + driver `pg`.
// Em Node (testes, scripts, build) há um único cliente por processo.
// No Cloudflare Worker uma conexão TCP não pode ser reaproveitada entre requisições,
// então cada requisição ganha o seu cliente (guardado no ExecutionContext dela).

function make(): PrismaClient {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL não definido.");
  const adapter = new PrismaPg({ connectionString, max: 3, connectionTimeoutMillis: 10_000, idleTimeoutMillis: 5_000 });
  return new PrismaClient({ adapter, log: ["error"] });
}

const isWorker = typeof navigator !== "undefined" && navigator.userAgent === "Cloudflare-Workers";
const perRequest = new WeakMap<object, PrismaClient>();
const g = globalThis as unknown as { __cbPrisma?: PrismaClient; __cbCtxKey?: symbol };

function requestKey(): object | null {
  if (!isWorker) return null;
  // OpenNext guarda o contexto da requisição atual neste símbolo global.
  const ctx = (globalThis as Record<symbol, { ctx?: object } | undefined>)[Symbol.for("__cloudflare-context__")];
  return ctx?.ctx ?? null;
}

export function db(): PrismaClient {
  const key = requestKey();
  if (key) {
    let c = perRequest.get(key);
    if (!c) perRequest.set(key, (c = make()));
    return c;
  }
  if (isWorker) return make(); // fora de requisição (não deve ocorrer)
  return (g.__cbPrisma ??= make());
}

// Mantém `prisma.x` funcionando em todo o código existente.
export const prisma: PrismaClient = new Proxy({} as PrismaClient, {
  get(_t, prop) {
    const c = db();
    const v = Reflect.get(c, prop, c);
    return typeof v === "function" ? v.bind(c) : v;
  },
});
