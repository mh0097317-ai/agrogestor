import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { requireOwner } from "@/lib/session";
import { prisma } from "@/lib/db";
import { flash } from "@/lib/flash";
import { BotStatusBadge, Button, Card, Empty, Field, Flash, inputClass, PageHeader, Row, SectionTitle } from "@/components/ui";
import { createBotAction } from "@/app/actions/painel";
import { formatLocal } from "@/lib/videos/slots";

const MOD = { VIDEOS: "Vídeos VIP", AFILIADOS: "Afiliados", CONSULTAS: "Consultas" } as const;

export default async function BotsPage(props: PageProps<"/bots">) {
  await requireOwner();
  const { ok, erro } = await flash(props.searchParams);
  const bots = await prisma.bot.findMany({ orderBy: { createdAt: "asc" }, include: { _count: { select: { destinations: true } } } });
  return (
    <div className="space-y-4">
      <PageHeader title="Bots" subtitle="Cada bot tem token, destinos e configuração próprios" />
      <Flash ok={ok} erro={erro} />
      <Card>
        <SectionTitle>Seus bots</SectionTitle>
        {bots.length === 0 ? (
          <Empty>Nenhum bot cadastrado. Comece pelo bot de vídeos.</Empty>
        ) : (
          bots.map((b) => (
            <Link key={b.id} href={`/bots/${b.id}`} className="block border-t border-line/70 first:border-t-0">
              <div className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold">{b.name}</div>
                  <div className="truncate text-xs text-faint">
                    {MOD[b.module]} · {b.username ? `@${b.username}` : "sem verificação"} · {b._count.destinations} destino(s)
                    {b.lastCheckAt ? ` · conferido ${formatLocal(b.lastCheckAt)}` : ""}
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <BotStatusBadge status={b.paused ? "PAUSED" : b.status} />
                  <ChevronRight size={18} className="text-faint" />
                </div>
              </div>
            </Link>
          ))
        )}
      </Card>
      <Card>
        <SectionTitle>Novo bot</SectionTitle>
        <form action={createBotAction} className="space-y-3">
          <Field label="Módulo">
            <select name="module" className={inputClass} defaultValue="VIDEOS">
              <option value="VIDEOS">Vídeos VIP</option>
              <option value="AFILIADOS">Afiliados</option>
              <option value="CONSULTAS">Consultas (fica desligado)</option>
            </select>
          </Field>
          <Field label="Nome no painel">
            <input name="name" required maxLength={60} placeholder="Ex.: Bot de vídeos" className={inputClass} />
          </Field>
          <Field label="Servidor do Telegram" hint="Bot criado no @BotFather do app normal = servidor principal. Em qualquer opção, envios reais seguem travados pelo Modo seguro.">
            <select name="environment" className={inputClass} defaultValue="PRODUCTION">
              <option value="PRODUCTION">Principal (bot criado no app normal do Telegram)</option>
              <option value="TEST">Servidor de testes (só bots criados no Telegram de teste)</option>
            </select>
          </Field>
          <Button full>Cadastrar bot</Button>
        </form>
      </Card>
    </div>
  );
}
