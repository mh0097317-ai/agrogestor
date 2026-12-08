import { Building2, Lock, ShieldOff } from "lucide-react";
import { requireOwner } from "@/lib/session";
import { consultasFlags } from "@/lib/config";
import { prisma } from "@/lib/db";
import { flash } from "@/lib/flash";
import { cnpjStats } from "@/lib/cnpj/service";
import { cnpjPlanAction } from "@/app/actions/painel";
import { Badge, Button, Card, Field, Flash, inputClass, PageHeader, SectionTitle, Stat } from "@/components/ui";

export default async function ConsultasPage(props: PageProps<"/consultas">) {
  await requireOwner();
  const { ok, erro } = await flash(props.searchParams);
  const f = consultasFlags();
  const bot = await prisma.bot.findFirst({ where: { module: "CONSULTAS" }, orderBy: { createdAt: "asc" } });
  const st = bot ? await cnpjStats(bot.id) : null;
  return (
    <div className="space-y-4">
      <PageHeader title="Consultas" subtitle="Duas áreas separadas, ambas desligadas até haver fonte e autenticação aprovadas." />
      <Flash ok={ok} erro={erro} />
      <Card>
        <div className="flex items-start gap-3">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand/12 text-brand">
            <Building2 size={20} />
          </div>
          <div className="flex-1">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-semibold">Empresas por CNPJ (dados públicos)</h3>
              <Badge tone={f.cnpj ? "ok" : "neutral"}>{f.cnpj ? "Ligado" : "Desligado"}</Badge>
            </div>
            <p className="mt-1 text-sm text-muted">Somente dados cadastrais públicos de empresas (BrasilAPI / Receita). Sócios não são mostrados. Liga com CONSULTAS_CNPJ_ENABLED=true no servidor.</p>
          </div>
        </div>
      </Card>
      {!bot || !st ? (
        <Card>
          <p className="text-sm text-muted">Cadastre um bot do módulo Consultas em Bots (separado do bot de vídeos).</p>
        </Card>
      ) : (
        <Card>
          <SectionTitle>Bot de CNPJ · @{bot.username ?? "não verificado"}</SectionTitle>
          <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat label="Pessoas" value={st.users} />
            <Stat label="Grátis" value={st.free} />
            <Stat label="Com crédito" value={st.credit} />
            <Stat label="Pacotes pagos" value={st.orders} />
          </div>
          <form action={cnpjPlanAction} className="space-y-3">
            <input type="hidden" name="botId" value={bot.id} />
            <Field label="Consultas grátis por pessoa">
              <input name="freeCount" type="number" min={0} max={50} defaultValue={st.plan.freeCount} className={inputClass} />
            </Field>
            <Field label="Consultas por pacote">
              <input name="packSize" type="number" min={1} max={1000} defaultValue={st.plan.packSize} className={inputClass} />
            </Field>
            <Field label="Preço do pacote (Stars) — vazio = venda fechada">
              <input name="priceStars" type="number" min={1} defaultValue={st.plan.priceStars ?? ""} className={inputClass} />
            </Field>
            <Button full>Salvar plano</Button>
          </form>
          <p className="mt-3 text-xs text-muted">A cobrança só sai de verdade com o Modo seguro desligado e as consultas ligadas. Consulta sem resultado não desconta.</p>
        </Card>
      )}
      <Card>
        <div className="flex items-start gap-3">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand/12 text-brand">
            <Lock size={20} />
          </div>
          <div className="flex-1">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-semibold">Área do titular</h3>
              <Badge tone={f.titular ? "ok" : "neutral"}>{f.titular ? "Ligado" : "Desligado"}</Badge>
            </div>
            <p className="mt-1 text-sm text-muted">O titular autenticado vê só os próprios dados, em base autorizada. O acesso de um titular nunca alcança o de outro.</p>
          </div>
        </div>
      </Card>
      <Card className="border-bad/30">
        <div className="flex items-start gap-3">
          <ShieldOff size={20} className="mt-0.5 shrink-0 text-bad" />
          <div className="text-sm text-muted">
            <p className="font-semibold text-ink">Fora do escopo, por decisão</p>
            <p className="mt-1">Busca de dados pessoais de terceiros por CPF, scraping de bases restritas e guarda de CPF no chat do Telegram. O bot recusa mensagens com CPF sem armazená-las.</p>
                      </div>
        </div>
      </Card>
    </div>
  );
}
