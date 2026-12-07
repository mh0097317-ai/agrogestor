import { NextResponse } from "next/server";
import { currentOwner } from "@/lib/session";
import { homeData, moduleStatus } from "@/lib/dashboard";

// Exemplo de rota de dados do painel: exige sessão válida no servidor (não basta o cookie existir).
export async function GET() {
  const owner = await currentOwner();
  if (!owner) return NextResponse.json({ error: "não autenticado" }, { status: 401 });
  const d = await homeData();
  return NextResponse.json({
    videos: moduleStatus(d.bots, "VIDEOS"),
    afiliados: moduleStatus(d.bots, "AFILIADOS"),
    consultas: moduleStatus(d.bots, "CONSULTAS"),
    fila: d.queued,
    proxima: d.nextPost?.slotAt ?? null,
  });
}
