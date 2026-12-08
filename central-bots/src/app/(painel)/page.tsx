import Link from "next/link";
import { ChevronRight, Crown, Link2, PlaySquare, Search, AlertTriangle, CalendarClock } from "lucide-react";
import { requireOwner } from "@/lib/session";
import { homeData, moduleStatus } from "@/lib/dashboard";
import { Badge, BotStatusBadge, Card, POST_STATUS, Stat } from "@/components/ui";
import { formatLocal } from "@/lib/videos/slots";
import { isLive } from "@/lib/telegram/gate";

function greeting(now: Date) {
  const h = Number(new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "numeric", hourCycle: "h23" }).format(now));
  return h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite";
}

function ModuleCard({ href, icon, title, status, children }: { href: string; icon: React.ReactNode; title: string; status: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="group block focus:outline-none">
      <Card className="h-full transition group-hover:border-brand/40 group-focus-visible:ring-4 group-focus-visible:ring-brand/30">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="grid h-11 w-11 place-items-center rounded-xl bg-brand/12 text-brand ring-1 ring-inset ring-brand/20">{icon}</div>
            <div>
              <h3 className="text-[17px] font-semibold tracking-tight">{title}</h3>
              <div className="mt-1">
                <BotStatusBadge status={status} />
              </div>
            </div>
          </div>
          <ChevronRight size={20} className="mt-1 text-faint transition group-hover:translate-x-0.5 group-hover:text-brand" />
        </div>
        {children}
      </Card>
    </Link>
  );
}

export default async function Home() {
  await requireOwner();
  const now = new Date();
  const d = await homeData(now);
  const live = isLive();
  return (
    <div className="space-y-5">
      <header>
        <p className="text-sm text-muted">
          {new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "long", day: "numeric", month: "long" }).format(now)}
        </p>
        <h1 className="mt-0.5 text-[28px] font-bold tracking-tight">{greeting(now)} 👋</h1>
      </header>

      {!live && (
        <div className="flex items-start gap-3 rounded-2xl bg-ok/8 px-4 py-3 text-sm ring-1 ring-inset ring-ok/20">
          <span className="mt-0.5 h-2 w-2 shrink-0 rounded-full bg-ok shadow-[0_0_10px] shadow-ok" />
          <p className="text-ink/90">
            <b className="font-semibold text-ok">Modo seguro ligado.</b> Nada é enviado, cobrado ou removido de verdade: as ações ficam registradas como simuladas.
          </p>
        </div>
      )}

      {(d.review > 0 || d.pendingBatches > 0) && (
        <Link href="/videos" className="flex items-center gap-3 rounded-2xl bg-warn/8 px-4 py-3 text-sm ring-1 ring-inset ring-warn/25">
          <AlertTriangle size={18} className="shrink-0 text-warn" />
          <span className="flex-1">
            {d.review > 0 && <>{d.review} envio(s) precisam de revisão. </>}
            {d.pendingBatches > 0 && <>{d.pendingBatches} lote(s) aguardando aprovação.</>}
          </span>
          <ChevronRight size={18} className="text-warn" />
        </Link>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-3 xl:col-span-1">
          <ModuleCard href="/videos" icon={<PlaySquare size={22} />} title="Vídeos VIP" status={moduleStatus(d.bots, "VIDEOS")}>
            <div className="rounded-xl bg-surface-2 p-3 ring-1 ring-inset ring-line">
              <div className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-wide text-faint">
                <CalendarClock size={13} /> Próxima postagem
              </div>
              {d.nextPost ? (
                <div className="mt-1">
                  <div className="text-lg font-semibold tabular-nums">{formatLocal(d.nextPost.slotAt)}</div>
                  <div className="truncate text-sm text-muted">
                    {d.nextPost.video.name} · {d.nextPost.destination.kind === "VIP" ? "Grupo VIP" : d.nextPost.destination.kind === "FREE" ? "Prévia grátis" : "Teste"}
                  </div>
                </div>
              ) : (
                <div className="mt-1 text-sm text-muted">Nada agendado</div>
              )}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <Stat label="Na fila" value={d.queued} />
              <Stat label="Passes ativos" value={d.activePasses} />
            </div>
            <div className="mt-4">
              <div className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-faint">Últimos resultados</div>
              {d.lastResults.length ? (
                <ul className="space-y-1.5">
                  {d.lastResults.map((p) => (
                    <li key={p.id} className="flex items-center justify-between gap-2 text-sm">
                      <span className="truncate text-ink/90">{p.video.name}</span>
                      <Badge tone={POST_STATUS[p.status].tone}>{POST_STATUS[p.status].label}</Badge>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-faint">Nenhum envio ainda.</p>
              )}
            </div>
          </ModuleCard>
        </div>

        <ModuleCard href="/afiliados" icon={<Link2 size={22} />} title="Afiliados" status={moduleStatus(d.bots, "AFILIADOS")}>
          <div className="grid grid-cols-2 gap-2">
            <Stat label="Para revisar" value={d.affPending} />
            <Stat label="Agendados" value={d.affScheduled} />
          </div>
          <p className="mt-3 text-sm text-muted">Bot e canal separados. Nada é publicado sem a sua aprovação.</p>
        </ModuleCard>

        <ModuleCard href="/consultas" icon={<Search size={22} />} title="Consultas" status={moduleStatus(d.bots, "CONSULTAS")}>
          <p className="text-sm text-muted">CNPJ público e área do titular ficam desligados até haver fonte e autenticação aprovadas.</p>
          <p className="mt-2 text-sm text-faint">Sem busca de CPF de terceiros.</p>
        </ModuleCard>
      </div>

      <Link href="/vip" className="block">
        <Card className="flex items-center gap-3 transition hover:border-brand/40">
          <div className="grid h-10 w-10 place-items-center rounded-xl bg-[#f5b301]/12 text-[#f5b301] ring-1 ring-inset ring-[#f5b301]/25">
            <Crown size={20} />
          </div>
          <div className="flex-1">
            <div className="font-semibold">Passe VIP · 30 dias</div>
            <div className="text-sm text-muted">Telegram Stars, sem renovação automática</div>
          </div>
          <ChevronRight size={20} className="text-faint" />
        </Card>
      </Link>
    </div>
  );
}
