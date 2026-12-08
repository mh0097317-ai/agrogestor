import { notFound } from "next/navigation";
import { Check, X, KeyRound, ShieldCheck } from "lucide-react";
import { requireOwner } from "@/lib/session";
import { prisma } from "@/lib/db";
import { flash } from "@/lib/flash";
import { Badge, BotStatusBadge, Button, Card, Empty, Field, Flash, inputClass, PageHeader, Row, SectionTitle } from "@/components/ui";
import { formatLocal } from "@/lib/videos/slots";
import { videoSettings } from "@/lib/config";
import type { PermissionCheck } from "@/lib/telegram/verify";
import {
  botEnvironmentAction,
  pollUpdatesAction,
  addDestinationAction,
  authorizeDestinationAction,
  pauseBotAction,
  removeDestinationAction,
  setTokenAction,
  slotsAction,
  verifyBotAction,
  webhookAction,
} from "@/app/actions/painel";

const KIND = { TEST: "Teste", FREE: "Prévia grátis", VIP: "Grupo VIP", AFFILIATE: "Canal de afiliados" } as const;
const KINDS = { VIDEOS: ["TEST", "FREE", "VIP"], AFILIADOS: ["TEST", "AFFILIATE"], CONSULTAS: ["TEST"] } as const;

export default async function BotPage(props: PageProps<"/bots/[id]">) {
  await requireOwner();
  const { id } = await props.params;
  const { ok, erro } = await flash(props.searchParams);
  const bot = await prisma.bot.findUnique({ where: { id }, include: { destinations: { orderBy: { createdAt: "asc" } }, checks: { orderBy: { createdAt: "desc" }, take: 5 } } });
  if (!bot) notFound();
  const s = videoSettings(bot.settings);
  return (
    <div className="space-y-4">
      <PageHeader title={bot.name} subtitle={`${bot.environment === "TEST" ? "Servidor de testes do Telegram" : "Servidor principal do Telegram"}${bot.username ? ` · @${bot.username}` : ""}`} back="/bots" />
      <Flash ok={ok} erro={erro} />

      <Card>
        <div className="flex items-center justify-between gap-2">
          <SectionTitle>Conexão</SectionTitle>
          <BotStatusBadge status={bot.paused ? "PAUSED" : bot.status} />
        </div>
        <p className="text-sm text-muted">
          {bot.lastCheckAt ? `Última verificação: ${formatLocal(bot.lastCheckAt)}` : "Ainda não verificado."}
          {bot.lastError ? <span className="block text-bad">{bot.lastError}</span> : null}
        </p>
        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          <form action={verifyBotAction}>
            <input type="hidden" name="botId" value={bot.id} />
            <Button full disabled={!bot.tokenEncrypted}>
              <ShieldCheck size={18} /> Verificar (sem enviar nada)
            </Button>
          </form>
          <form action={pauseBotAction}>
            <input type="hidden" name="botId" value={bot.id} />
            <input type="hidden" name="paused" value={bot.paused ? "0" : "1"} />
            <Button variant="secondary" full>
              {bot.paused ? "Retomar bot" : "Pausar bot"}
            </Button>
          </form>
        </div>
      </Card>

      <Card>
        <SectionTitle>Servidor do Telegram</SectionTitle>
        <p className="mb-3 text-sm text-muted">
          Bot criado no @BotFather do app normal precisa do servidor <b>principal</b>. O de testes só reconhece bots criados no Telegram de teste. Isso não liga envio nenhum.
        </p>
        <form action={botEnvironmentAction} className="flex gap-2">
          <input type="hidden" name="botId" value={bot.id} />
          <select name="environment" defaultValue={bot.environment} className={inputClass}>
            <option value="PRODUCTION">Principal</option>
            <option value="TEST">Servidor de testes</option>
          </select>
          <Button variant="secondary">Salvar</Button>
        </form>
      </Card>

      {bot.tokenEncrypted && (
        <Card>
          <SectionTitle>Receber mensagens agora</SectionTitle>
          <p className="mb-3 text-sm text-muted">
            Para testar sem webhook (porta do painel privada): busca no Telegram as mensagens mandadas ao bot (/start, /video, CNPJ, vídeos seus) e trata cada uma.
            {" "}Com o Modo seguro ligado, as respostas ficam só simuladas.
          </p>
          <form action={pollUpdatesAction}>
            <input type="hidden" name="botId" value={bot.id} />
            <Button variant="secondary" full>
              Receber mensagens agora
            </Button>
          </form>
        </Card>
      )}

      <Card>
        <SectionTitle>Token do bot</SectionTitle>
        <p className="mb-3 text-sm text-muted">
          {bot.tokenEncrypted ? "Configurado e cifrado no servidor. Ele não é exibido de volta." : "Cole o token do @BotFather. Ele é cifrado no servidor e nunca volta para a tela."}
        </p>
        <form action={setTokenAction} className="space-y-3">
          <input type="hidden" name="botId" value={bot.id} />
          <input name="token" type="password" autoComplete="off" required placeholder={bot.tokenEncrypted ? "Substituir token" : "123456789:ABC…"} className={inputClass} />
          <Button variant="secondary" full>
            <KeyRound size={17} /> {bot.tokenEncrypted ? "Substituir token" : "Salvar token"}
          </Button>
        </form>
      </Card>

      <Card>
        <SectionTitle>Destinos</SectionTitle>
        {bot.destinations.length === 0 ? (
          <Empty>Nenhum destino. Comece por um grupo de TESTE privado.</Empty>
        ) : (
          bot.destinations.map((d) => {
            const checks = (d.permissions as PermissionCheck[] | null) ?? [];
            return (
              <div key={d.id} className="border-t border-line/70 py-3 first:border-t-0 first:pt-0">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold">{d.title ?? d.chatId}</div>
                    <div className="text-xs text-faint">
                      {KIND[d.kind]} · {d.chatId}
                      {d.chatType ? ` · ${d.chatType}` : ""}
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <Badge tone={d.authorized ? "ok" : "neutral"}>{d.authorized ? "Autorizado" : "Não autorizado"}</Badge>
                    {d.verifiedAt ? <Badge tone="ok">Permissões OK</Badge> : d.lastError ? <Badge tone="bad">Pendências</Badge> : null}
                  </div>
                </div>
                {checks.length > 0 && (
                  <ul className="mt-2 grid gap-1 sm:grid-cols-2">
                    {checks.map((c) => (
                      <li key={c.key} className={`flex items-center gap-1.5 text-xs ${c.ok ? "text-ok" : c.required ? "text-bad" : "text-faint"}`}>
                        {c.ok ? <Check size={14} /> : <X size={14} />} {c.label}
                        {!c.required && " (opcional)"}
                      </li>
                    ))}
                  </ul>
                )}
                {d.lastError && !checks.length && <p className="mt-1 text-xs text-bad">{d.lastError}</p>}
                <div className="mt-2 flex gap-2">
                  <form action={authorizeDestinationAction}>
                    <input type="hidden" name="botId" value={bot.id} />
                    <input type="hidden" name="destinationId" value={d.id} />
                    <input type="hidden" name="authorized" value={d.authorized ? "0" : "1"} />
                    <Button size="sm" variant="secondary">
                      {d.authorized ? "Desautorizar" : "Autorizar"}
                    </Button>
                  </form>
                  <form action={removeDestinationAction}>
                    <input type="hidden" name="botId" value={bot.id} />
                    <input type="hidden" name="destinationId" value={d.id} />
                    <Button size="sm" variant="ghost">
                      Remover
                    </Button>
                  </form>
                </div>
              </div>
            );
          })
        )}
        <form action={addDestinationAction} className="mt-4 space-y-3 rounded-xl bg-surface-2 p-3 ring-1 ring-inset ring-line">
          <input type="hidden" name="botId" value={bot.id} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Tipo">
              <select name="kind" className={inputClass}>
                {KINDS[bot.module].map((k) => (
                  <option key={k} value={k}>
                    {KIND[k]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="ID do chat">
              <input name="chatId" required placeholder="-1001234567890" className={inputClass} />
            </Field>
          </div>
          <Button variant="secondary" full>
            Adicionar destino
          </Button>
        </form>
      </Card>

      {bot.module === "VIDEOS" && (
        <Card>
          <SectionTitle>Horários do VIP</SectionTitle>
          <form action={slotsAction} className="space-y-3">
            <input type="hidden" name="botId" value={bot.id} />
            <Field label="Horários diários (America/Sao_Paulo)" hint="Separe por vírgula. Piloto: 12:00, 19:00.">
              <input name="slots" defaultValue={s.slots.join(", ")} className={inputClass} />
            </Field>
            <Button variant="secondary" full>
              Salvar horários
            </Button>
          </form>
        </Card>
      )}

      <Card>
        <SectionTitle>Webhook</SectionTitle>
        <p className="mb-3 text-sm text-muted">Necessário para receber /comprar, pagamentos e pedidos de entrada. Protegido por segredo próprio do bot.</p>
        <form action={webhookAction}>
          <input type="hidden" name="botId" value={bot.id} />
          <Button variant="secondary" full disabled={!bot.tokenEncrypted}>
            Ativar webhook
          </Button>
        </form>
      </Card>

      <Card>
        <SectionTitle>Histórico de verificações</SectionTitle>
        {bot.checks.length === 0 ? (
          <Empty>Nenhuma verificação.</Empty>
        ) : (
          bot.checks.map((c) => (
            <Row key={c.id}>
              <span className="truncate text-sm">{c.summary}</span>
              <span className="shrink-0 text-xs text-faint">{formatLocal(c.createdAt)}</span>
            </Row>
          ))
        )}
      </Card>
    </div>
  );
}
