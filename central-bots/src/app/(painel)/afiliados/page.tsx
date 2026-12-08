import Link from "next/link";
import { requireOwner } from "@/lib/session";
import { prisma } from "@/lib/db";
import { flash } from "@/lib/flash";
import { Badge, BotStatusBadge, Button, Card, Empty, Field, Flash, inputClass, PageHeader, SectionTitle, buttonClass, type Tone } from "@/components/ui";
import { formatLocal } from "@/lib/videos/slots";
import { AFFILIATE_LABEL } from "@/lib/affiliates";
import { OfertAppCard } from "@/components/ofertapp-card";
import { approveLinkAction, confirmPriceAction, domainsAction, importLinksAction, pauseLinkAction } from "@/app/actions/painel";

const ST: Record<string, { l: string; t: Tone }> = {
  INVALID: { l: "Recusado", t: "bad" },
  DUPLICATE: { l: "Duplicado", t: "warn" },
  PENDING_REVIEW: { l: "Revisar", t: "info" },
  APPROVED: { l: "Aprovado", t: "ok" },
  SCHEDULED: { l: "Agendado", t: "ok" },
  PAUSED: { l: "Pausado", t: "warn" },
  SENT: { l: "Publicado", t: "ok" },
  SIMULATED: { l: "Simulado", t: "neutral" },
  UNCERTAIN: { l: "Incerto", t: "warn" },
  FAILED: { l: "Falhou", t: "bad" },
};

export default async function AfiliadosPage(props: PageProps<"/afiliados">) {
  await requireOwner();
  const { ok, erro } = await flash(props.searchParams);
  const bot = await prisma.bot.findFirst({ where: { module: "AFILIADOS" }, include: { allowedDomains: true, destinations: true }, orderBy: { createdAt: "asc" } });
  if (!bot) {
    return (
      <div className="space-y-4">
        <PageHeader title="Afiliados" subtitle="Bot e canal separados" />
        <Flash ok={ok} erro={erro} />
        <OfertAppCard />
        <Card>
          <Empty>Nenhum bot de afiliados cadastrado aqui (opcional: o OfertApp já cuida dos afiliados).</Empty>
          <Link href="/bots" className={`${buttonClass("primary", "md", true)} mt-4`}>
            Cadastrar bot de afiliados
          </Link>
        </Card>
      </div>
    );
  }
  const links = await prisma.affiliateLink.findMany({ where: { botId: bot.id }, orderBy: { createdAt: "desc" }, take: 40 });
  const channel = bot.destinations.find((d) => d.kind === "AFFILIATE");
  return (
    <div className="space-y-4">
      <PageHeader title="Afiliados" subtitle="Importe, revise, agende e pause. Nada sai sem a sua aprovação." />
      <Flash ok={ok} erro={erro} />
      <OfertAppCard />
      <Card>
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="truncate font-semibold">{bot.name}</div>
            <div className="truncate text-sm text-muted">Canal: {channel ? `${channel.title ?? channel.chatId}${channel.authorized ? "" : " (não autorizado)"}` : "não cadastrado"}</div>
          </div>
          <BotStatusBadge status={bot.paused ? "PAUSED" : bot.status} />
        </div>
        <p className="mt-3 rounded-xl bg-surface-2 px-3 py-2 text-xs text-muted ring-1 ring-inset ring-line">Toda publicação termina com: “{AFFILIATE_LABEL}”</p>
      </Card>

      <Card>
        <SectionTitle>Domínios autorizados</SectionTitle>
        <form action={domainsAction} className="space-y-3">
          <input type="hidden" name="botId" value={bot.id} />
          <textarea name="domains" rows={2} defaultValue={bot.allowedDomains.map((d) => d.domain).join("\n")} placeholder="loja.exemplo.com" className={`${inputClass} h-auto py-3`} />
          <Button variant="secondary" full>
            Salvar domínios
          </Button>
        </form>
      </Card>

      <Card>
        <SectionTitle>Importar links</SectionTitle>
        <form action={importLinksAction} className="space-y-3">
          <input type="hidden" name="botId" value={bot.id} />
          <Field label="Um por linha: URL | título | preço (opcional)" hint="Preço só é publicado depois que você confirmar que conferiu.">
            <textarea name="lines" rows={4} required placeholder="https://loja.exemplo.com/produto | Nome do produto | R$ 99,90" className={`${inputClass} h-auto py-3 text-sm`} />
          </Field>
          <Button full>Importar para revisão</Button>
        </form>
      </Card>

      <Card>
        <SectionTitle>Links</SectionTitle>
        {links.length === 0 ? (
          <Empty>Nenhum link importado.</Empty>
        ) : (
          links.map((l) => (
            <div key={l.id} className="border-t border-line/70 py-3 first:border-t-0 first:pt-0">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium">{l.title}</div>
                  <div className="truncate text-xs text-faint">
                    {l.domain}
                    {l.priceText ? ` · ${l.priceText}${l.priceConfirmedAt ? " ✓" : " (não conferido)"}` : ""}
                    {l.scheduledAt ? ` · ${formatLocal(l.scheduledAt)}` : ""}
                  </div>
                  {Array.isArray(l.issues) && l.issues.length > 0 && <div className="text-xs text-bad">{(l.issues as string[]).join(" · ")}</div>}
                </div>
                <Badge tone={ST[l.status].t}>{ST[l.status].l}</Badge>
              </div>
              {["PENDING_REVIEW", "APPROVED", "PAUSED"].includes(l.status) && (
                <form action={approveLinkAction} className="mt-2 flex flex-wrap items-center gap-2">
                  <input type="hidden" name="linkId" value={l.id} />
                  <input type="datetime-local" name="when" className={`${inputClass} h-9 w-auto text-sm`} aria-label="Horário (Brasília)" />
                  <Button size="sm">Aprovar</Button>
                </form>
              )}
              <div className="mt-2 flex flex-wrap gap-2">
                {l.priceText && !l.priceConfirmedAt && (
                  <form action={confirmPriceAction}>
                    <input type="hidden" name="linkId" value={l.id} />
                    <Button size="sm" variant="secondary">
                      Conferi o preço
                    </Button>
                  </form>
                )}
                {["SCHEDULED", "APPROVED", "PAUSED"].includes(l.status) && (
                  <form action={pauseLinkAction}>
                    <input type="hidden" name="linkId" value={l.id} />
                    <input type="hidden" name="paused" value={l.status === "PAUSED" ? "0" : "1"} />
                    <Button size="sm" variant="secondary">
                      {l.status === "PAUSED" ? "Retomar" : "Pausar"}
                    </Button>
                  </form>
                )}
              </div>
            </div>
          ))
        )}
      </Card>
    </div>
  );
}
