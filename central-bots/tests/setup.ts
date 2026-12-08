import { beforeEach, afterAll } from "vitest";
import { randomBytes } from "node:crypto";

// Banco SÓ de teste: é apagado a cada teste. Nunca aponte para o banco real.
if (!process.env.TEST_DATABASE_URL) throw new Error("Defina TEST_DATABASE_URL (banco exclusivo de testes).");
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.DATABASE_URL_UNPOOLED = process.env.TEST_DATABASE_URL;
process.env.OWNER_EMAIL = "dono@teste.local";
process.env.APP_ENCRYPTION_KEY = randomBytes(32).toString("base64");
process.env.TELEGRAM_LIVE_ACTIONS = "false";

const { prisma } = await import("@/lib/db");
const { __setTelegramFactory, __setSingleTestSend } = await import("@/lib/telegram/gate");
const { __setDriveSource } = await import("@/lib/drive");

beforeEach(async () => {
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`SELECT tablename::text AS tablename FROM pg_tables WHERE schemaname='public' AND tablename <> '_prisma_migrations'`;
  await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(", ")} CASCADE`);
  __setTelegramFactory(null, false);
  __setSingleTestSend(false);
  process.env.OWNER_TELEGRAM_ID = "777000111";
  __setDriveSource(null);
});

afterAll(async () => {
  await prisma.$disconnect();
});
