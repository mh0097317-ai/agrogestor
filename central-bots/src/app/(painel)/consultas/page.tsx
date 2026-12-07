import { Building2, Lock, ShieldOff } from "lucide-react";
import { requireOwner } from "@/lib/session";
import { consultasFlags } from "@/lib/config";
import { Badge, Card, PageHeader } from "@/components/ui";

export default async function ConsultasPage() {
  await requireOwner();
  const f = consultasFlags();
  return (
    <div className="space-y-4">
      <PageHeader title="Consultas" subtitle="Duas áreas separadas, ambas desligadas até haver fonte e autenticação aprovadas." />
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
            <p className="mt-1 text-sm text-muted">Somente dados cadastrais públicos de empresas. Requer fonte oficial aprovada antes de ligar.</p>
          </div>
        </div>
      </Card>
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
            <p className="mt-2 text-faint">R$ 5 por consulta permitida é apenas ideia comercial: nenhuma cobrança configurada.</p>
          </div>
        </div>
      </Card>
    </div>
  );
}
