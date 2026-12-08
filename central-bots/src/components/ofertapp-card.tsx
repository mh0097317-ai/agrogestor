import { ExternalLink } from "lucide-react";
import { ofertAppStatus } from "@/lib/ofertapp";
import { Badge, Card, SectionTitle, Stat } from "@/components/ui";

// Cartão somente leitura: o OfertApp continua sendo quem cuida dos afiliados.
export async function OfertAppCard() {
  const s = await ofertAppStatus();
  if (!s.configured) {
    return (
      <Card>
        <SectionTitle>OfertApp (afiliados)</SectionTitle>
        <p className="text-sm text-muted">
          Não conectado. Para ver o status aqui, defina no servidor <code>OFERTAPP_URL</code> (https) e <code>OFERTAPP_API_KEY</code>. A Central só lê; não publica nada no OfertApp.
        </p>
      </Card>
    );
  }
  return (
    <Card>
      <SectionTitle action={<Badge tone={s.health.ok ? "ok" : "bad"}>{s.health.ok ? "No ar" : "Fora do ar"}</Badge>}>OfertApp (afiliados)</SectionTitle>
      <div className="mb-3 flex items-center gap-1 text-xs text-muted">
        <ExternalLink size={12} /> {s.host}
        {s.health.revision ? ` · versão ${s.health.revision}` : ""}
        {s.health.ok ? ` · agendador ${s.health.scheduler ? "rodando" : "parado"}` : s.health.error ? ` · ${s.health.error}` : ""}
      </div>
      {s.stats ? (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Stat label="Usuários" value={s.stats.users} sub={`+${s.stats.newToday} hoje`} />
          <Stat label="Ativos hoje" value={s.stats.activeToday} />
          <Stat label="Leads" value={s.stats.leads} />
          <Stat label="Ofertas" value={s.stats.offers} />
        </div>
      ) : (
        <p className="text-sm text-muted">Números indisponíveis: {s.statsError}</p>
      )}
      <p className="mt-3 text-xs text-faint">Somente leitura. Para publicar ou editar ofertas, use o painel do OfertApp.</p>
    </Card>
  );
}
