import { requireOwner } from "@/lib/session";
import { prisma } from "@/lib/db";
import { flash } from "@/lib/flash";
import { getPlan } from "@/lib/vip/service";
import { Badge, Button, Card, Empty, Field, Flash, inputClass, PageHeader, Row, SectionTitle, Stat, type Tone } from "@/components/ui";
import { formatLocal } from "@/lib/videos/slots";
import { priceAction, refundAction, retryNotificationAction } from "@/app/actions/painel";

const ORDER: Record<string, { l: string; t: Tone }> = {
  CREATED: { l: "Criado", t: "neutral" },
  PRECHECKOUT_OK: { l: "Pendente", t: "info" },
  PAID: { l: "Pago", t: "ok" },
  REFUNDED: { l: "Reembolsado", t: "warn" },
  REJECTED: { l: "Em análise", t: "bad" },
  EXPIRED: { l: "Expirado", t: "neutral" },
};

export default async function VipPage(props: PageProps<"/vip">) {
  await requireOwner();
  const { ok, erro } = await flash(props.searchParams);
  const now = new Date();
  const plan = await getPlan();
  const [active, expiring, orders, failedNotices, joins] = await Promise.all([
    prisma.vipPass.count({ where: { status: "ACTIVE", validUntil: { gt: now } } }),
    prisma.vipPass.count({ where: { status: "ACTIVE", validUntil: { gt: now, lte: new Date(now.getTime() + 2 * 86400e3) } } }),
    prisma.vipOrder.findMany({ orderBy: { createdAt: "desc" }, take: 20 }),
    prisma.outbox.findMany({ where: { status: "FAILED" }, orderBy: { createdAt: "desc" }, take: 10 }),
    prisma.joinDecision.findMany({ orderBy: { createdAt: "desc" }, take: 8 }),
  ]);
  return (
    <div className="space-y-4">
      <PageHeader title="Passe VIP" subtitle="30 dias · pagamento único em Telegram Stars · sem renovação automática" />
      <Flash ok={ok} erro={erro} />
      <div className="grid grid-cols-3 gap-2">
        <Stat label="Ativos" value={active} />
        <Stat label="Vencem em 2d" value={expiring} />
        <Stat label="Preço" value={plan.priceStars ? `${plan.priceStars} ⭐` : "—"} />
      </div>

      <Card>
        <SectionTitle>Preço do passe</SectionTitle>
        <form action={priceAction} className="space-y-3">
          <Field label="Valor em Stars (XTR)" hint="Sem valor predefinido. Em branco = vendas fechadas (/comprar responde que ainda não abriu).">
            <input name="price" type="number" inputMode="numeric" min={1} max={100000} defaultValue={plan.priceStars ?? ""} placeholder="Defina o valor" className={inputClass} />
          </Field>
          <Button full>Salvar preço</Button>
        </form>
        <ul className="mt-4 space-y-1.5 text-sm text-muted">
          <li>• Pré-checkout e pedido pendente não liberam acesso.</li>
          <li>• Só o pagamento confirmado pelo Telegram, com conta, pedido, moeda e valor conferidos, libera 30 dias.</li>
          <li>• Comprar antes do fim soma 30 dias; depois do fim começa um passe novo.</li>
          <li>• Convite com pedido de entrada: só a conta que comprou é aprovada.</li>
        </ul>
      </Card>

      <Card>
        <SectionTitle>Pedidos</SectionTitle>
        {orders.length === 0 ? (
          <Empty>Nenhum pedido ainda.</Empty>
        ) : (
          orders.map((o) => (
            <div key={o.id} className="border-t border-line/70 py-3 first:border-t-0 first:pt-0">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-sm font-medium tabular-nums">
                    {o.amountStars} ⭐ · conta {o.telegramUserId.toString()}
                  </div>
                  <div className="text-xs text-faint">
                    {formatLocal(o.createdAt)} · {o.environment === "TEST" ? "teste" : "produção"}
                    {o.rejectReason ? ` · ${o.rejectReason}` : ""}
                  </div>
                </div>
                <Badge tone={ORDER[o.status].t}>{ORDER[o.status].l}</Badge>
              </div>
              {o.status === "PAID" && (
                <form action={refundAction} className="mt-2 flex items-center gap-3">
                  <input type="hidden" name="orderId" value={o.id} />
                  <label className="flex items-center gap-2 text-xs text-muted">
                    <input type="checkbox" name="confirm" className="h-4 w-4 accent-[#ef4444]" /> confirmar
                  </label>
                  <Button size="sm" variant="danger">
                    Reembolsar
                  </Button>
                </form>
              )}
            </div>
          ))
        )}
      </Card>

      <Card>
        <SectionTitle>Avisos com falha</SectionTitle>
        {failedNotices.length === 0 ? (
          <Empty>Nenhuma falha de aviso.</Empty>
        ) : (
          failedNotices.map((n) => (
            <Row key={n.id}>
              <div className="min-w-0">
                <div className="truncate text-sm">
                  {n.kind} · conta {n.telegramUserId.toString()}
                </div>
                <div className="truncate text-xs text-faint">{n.lastError}</div>
              </div>
              <form action={retryNotificationAction}>
                <input type="hidden" name="outboxId" value={n.id} />
                <Button size="sm" variant="secondary">
                  Reenviar
                </Button>
              </form>
            </Row>
          ))
        )}
      </Card>

      <Card>
        <SectionTitle>Pedidos de entrada no grupo</SectionTitle>
        {joins.length === 0 ? (
          <Empty>Nenhum pedido de entrada.</Empty>
        ) : (
          joins.map((j) => (
            <Row key={j.id}>
              <div className="min-w-0">
                <div className="text-sm">conta {j.telegramUserId.toString()}</div>
                <div className="truncate text-xs text-faint">
                  {j.reason}
                  {j.simulated ? " · simulado" : ""}
                </div>
              </div>
              <Badge tone={j.approved ? "ok" : "bad"}>{j.approved ? "Aprovado" : "Negado"}</Badge>
            </Row>
          ))
        )}
      </Card>
    </div>
  );
}
