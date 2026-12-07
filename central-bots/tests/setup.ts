import { beforeEach, afterAll } from "vitest";
import { randomBytes } from "node:crypto";

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgresql://cb:cb_local_dev@localhost:5432/centralbots_test";
process.env.OWNER_EMAIL = "dono@teste.local";
process.env.APP_ENCRYPTION_KEY = randomBytes(32).toString("base64");
process.env.TELEGRAM_LIVE_ACTIONS = "false";

const { prisma } = await import("@/lib/db");
const { __setTelegramFactory } = await import("@/lib/telegram/gate");
const { __setDriveSource } = await import("@/lib/drive");

beforeEach(async () => {
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename <> '_prisma_migrations'`;
  await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(", ")} CASCADE`);
  __setTelegramFactory(null, false);
  __setDriveSource(null);
});

afterAll(async () => {
  await prisma.$disconnect();
});
