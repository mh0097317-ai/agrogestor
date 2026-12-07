import { prisma } from "./db";
import type { Prisma } from "@prisma/client";

export async function audit(actor: string, action: string, target?: string, detail?: Prisma.InputJsonValue) {
  await prisma.auditLog.create({ data: { actor, action, target, detail } });
}
