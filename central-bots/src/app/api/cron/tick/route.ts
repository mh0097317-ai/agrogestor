import { NextResponse } from "next/server";
import { safeEqual } from "@/lib/crypto";
import { tick } from "@/lib/cron";

// Chamado pelo agendador da nuvem com Authorization: Bearer <CRON_SECRET>.
// Pode rodar várias vezes: nada é duplicado.
async function handle(req: Request) {
  const expected = process.env.CRON_SECRET ?? "";
  const got = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (expected.length < 16 || !safeEqual(got, expected)) return NextResponse.json({ error: "não autorizado" }, { status: 401 });
  return NextResponse.json(await tick());
}

export const GET = handle;
export const POST = handle;
export const maxDuration = 60;
