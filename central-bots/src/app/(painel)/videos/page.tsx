import Link from "next/link";
import { ArrowDown, ArrowUp, Pause, Play, FolderDown, FlaskConical, ChevronRight } from "lucide-react";
import { requireOwner } from "@/lib/session";
import { prisma } from "@/lib/db";
import { flash } from "@/lib/flash";
import { Badge, BotStatusBadge, Button, Card, Empty, Field, Flash, inputClass, PageHeader, POST_STATUS, Row, SectionTitle, Stat, buttonClass } from "@/components/ui";
import { formatLocal } from "@/lib/videos/slots";
import { videoSettings } from "@/lib/config";
import { driveConfigured } from "@/lib/drive";
import { singleTestStatus, ownerTelegramId } from "@/lib/videos/single-test";
import { singleTestSendEnabled } from "@/lib/telegram/gate";
import { importDriveAction, importManifestAction, moveVideoAction, pauseBotAction, pauseVideoAction, resolvePostAction, fetchTestClipsAction, sendTestClipAction, addLibraryAction, libraryActiveAction, libraryMoveAction } from "@/app/actions/painel";
import { privateVideoStats } from "@/lib/videos/private";

const SAMPLE = JSON.stringify(
  [
    { id: "demo-001", name: "aula-01.mp4", mimeType: "video/mp4", size: 18000000, md5Checksum: "a1", canDownload: true, commercialLicense: true },
    { id: "demo-002", name: "bastidores.mov", mimeType: "video/quicktime", size: 22000000, md5Checksum: "a2", canDownload: true },
  ],
  null,
  1,
);

export default async function VideosPage(props: PageProps<"/videos">) {
  await requireOwner();
  const { ok, erro } = await flash(props.searchParams);
  const bot = await prisma.bot.findFirst({ where: { module: "VIDEOS" }, include: { destinations: true }, orderBy: { createdAt: "asc" } });
  if (!bot) {
    return (
      <>
        <PageHeader title="Vídeos VIP" subtitle="Fila, prévia grátis e grupo privado" />
        <Flash ok={ok} erro={erro} />
        <Card>
          <Empty>Nenhum bot de vídeos cadastrado.</Empty>
          <Link href="/bots" className={`${buttonClass("primary", "md", true)} mt-4`}>
            Cadastrar bot de vídeos
          </Link>
        </Card>
      </>
    );
  }
  const s = videoSettings(bot.settings);
  const single = await singleTestStatus(bot.id);
  const lib = await privateVideoStats(bot.id);
  const inLib = new Set(lib.library.map((v) => v.fileUniqueId));
  const newClips = single.clips.filter((c) => !inLib.has(c.fileUniqueId));
  const [batches, queue, free, review, history] = await Promise.all([
    prisma.importBatch.findMany({ where: { botId: bot.id }, orderBy: { createdAt: "desc" }, take: 6, include: { _count: { select: { videos: true } } } }),
    prisma.video.findMany({
      where: { botId: bot.id, tier: "VIP", status: { in: ["APPROVED", "PAUSED"] }, posts: { none: { status: { in: ["SENT", "SIMULATED", "UNCERTAIN", "SENDING", "FAILED"] }, destination: { kind: "VIP" } } } },
      orderBy: { position: "asc" },
      include: { posts: { where: { status: "QUEUED" } }, batch: true },
      take: 30,
    }),
    prisma.video.findMany({ where: { botId: bot.id, tier: "FREE" }, orderBy: { freeSlot: "asc" }, include: { posts: true } }),
    prisma.scheduledPost.findMany({ where: { destination: { botId: bot.id }, status: { in: ["UNCERTAIN", "FAILED"] }, reviewNote: null }, include: { video: true, destination: true } }),
    prisma.scheduledPost.findMany({ where: { destination: { botId: bot.id }, status: { in: ["SENT", "SIMULATED"] } }, orderBy: { finishedAt: "desc" }, take: 8, include: { video: true, destination: true } }),
  ]);
  const vip = bot.destinations.find((d) => d.kind === "VIP");
  const next = queue.find((v) => v.posts[0]?.slotAt)?.posts[0];
  const kindLabel = { VIP: "Grupo VIP", FREE: "Prévia grátis", TEST: "Teste", AFFILIATE: "Canal" } as const;

  return (
    <div className="space-y-4">
      <PageHeader title="Vídeos VIP" subtitle={`Publica ${s.slots.join(" e ")} (Brasília) · ${s.freeCount} grátis fixos fora da cota`} />
      <Flash ok={ok} erro={erro} />

      <Card>
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="truncate font-semibold">{bot.name}</span>
              <BotStatusBadge status={bot.paused ? "PAUSED" : bot.status} />
            </div>
            <div className="mt-0.5 truncate text-sm text-muted">
              {bot.username ? `@${bot.username}` : "sem verificação"} · {bot.environment === "TEST" ? "ambiente de teste" : "produção"}
            </div>
          </div>
          <form action={pauseBotAction}>
            <input type="hidden" name="botId" value={bot.id} />
            <input type="hidden" name="back" value="/videos" />
            <input type="hidden" name="paused" value={bot.paused ? "0" : "1"} />
            <Button variant="secondary" size="sm">
              {bot.paused ? <Play size={15} /> : <Pause size={15} />} {bot.paused ? "Retomar" : "Pausar"}
            </Button>
          </form>
        </div>
        <div className="mt-4 grid grid-cols-3 gap-2">
          <Stat label="Próxima" value={next ? formatLocal(next.slotAt).split(" ")[1] : "—"} sub={next ? formatLocal(next.slotAt).split(" ")[0].replace(",", "") : "sem horário"} />
          <Stat label="Na fila" value={queue.filter((v) => v.status === "APPROVED").length} />
          <Stat label="Revisar" value={review.length} />
        </div>
        {!vip?.authorized && <p className="mt-3 text-sm text-warn">Grupo VIP não autorizado: a fila não recebe horários. Configure em Bots.</p>}
        <Link href={`/bots/${bot.id}`} className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-brand">
          Conexão, destinos e permissões <ChevronRight size={15} />
        </Link>
      </Card>

      {review.length > 0 && (
        <Card className="border-warn/40">
          <SectionTitle>Precisa de revisão</SectionTitle>
          <p className="mb-3 text-sm text-muted">Resultado incerto ou falha. Confira no grupo antes de decidir: nada é reenviado sozinho.</p>
          {review.map((p) => (
            <div key={p.id} className="border-t border-line/70 py-3 first:border-t-0 first:pt-0">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-sm font-medium">{p.video.name}</span>
                <Badge tone={POST_STATUS[p.status].tone}>{POST_STATUS[p.status].label}</Badge>
              </div>
              <p className="mt-1 text-xs text-faint">
                {kindLabel[p.destination.kind]} · {formatLocal(p.slotAt)} · {p.error}
              </p>
              <form action={resolvePostAction} className="mt-2 flex flex-wrap gap-2">
                <input type="hidden" name="postId" value={p.id} />
                <Button size="sm" variant="secondary" name="resolution" value="confirm_sent">
                  Chegou no grupo
                </Button>
                <Button size="sm" variant="secondary" name="resolution" value="requeue">
                  Não chegou: reagendar
                </Button>
                <Button size="sm" variant="danger" name="resolution" value="drop">
                  Descartar
                </Button>
              </form>
            </div>
          ))}
        </Card>
      )}

      <Card>
        <SectionTitle>Fila VIP</SectionTitle>
        {queue.length === 0 ? (
          <Empty>Fila vazia. Importe e aprove um lote.</Empty>
        ) : (
          <ol>
            {queue.map((v, i) => (
              <Row key={v.id}>
                <div className="flex min-w-0 items-center gap-3">
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-surface-2 text-xs font-semibold tabular-nums text-muted ring-1 ring-inset ring-line">{i + 1}</span>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">{v.name}</div>
                    <div className="text-xs text-faint">{v.status === "PAUSED" ? "pausado" : v.posts[0]?.slotAt ? formatLocal(v.posts[0].slotAt) : "sem horário"}</div>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {(["up", "down"] as const).map((dir) => (
                    <form key={dir} action={moveVideoAction}>
                      <input type="hidden" name="videoId" value={v.id} />
                      <input type="hidden" name="dir" value={dir} />
                      <button className="grid h-9 w-9 place-items-center rounded-lg text-muted hover:bg-white/5 hover:text-ink" aria-label={dir === "up" ? "Subir" : "Descer"}>
                        {dir === "up" ? <ArrowUp size={17} /> : <ArrowDown size={17} />}
                      </button>
                    </form>
                  ))}
                  <form action={pauseVideoAction}>
                    <input type="hidden" name="videoId" value={v.id} />
                    <input type="hidden" name="paused" value={v.status === "PAUSED" ? "0" : "1"} />
                    <button className="grid h-9 w-9 place-items-center rounded-lg text-muted hover:bg-white/5 hover:text-ink" aria-label={v.status === "PAUSED" ? "Retomar" : "Pausar"}>
                      {v.status === "PAUSED" ? <Play size={17} /> : <Pause size={17} />}
                    </button>
                  </form>
                </div>
              </Row>
            ))}
          </ol>
        )}
      </Card>

      <Card>
        <SectionTitle>Prévia grátis (fixos)</SectionTitle>
        {free.length === 0 ? (
          <Empty>Os 3 primeiros vídeos aprovados viram a prévia grátis.</Empty>
        ) : (
          free.map((v) => (
            <Row key={v.id}>
              <span className="truncate text-sm">
                {v.freeSlot}. {v.name}
              </span>
              {v.posts[0] ? <Badge tone={POST_STATUS[v.posts[0].status].tone}>{POST_STATUS[v.posts[0].status].label}</Badge> : <Badge>Aguardando destino</Badge>}
            </Row>
          ))
        )}
      </Card>

      <Card>
        <SectionTitle>Importar lote</SectionTitle>
        <form action={importDriveAction} className="space-y-3">
          <input type="hidden" name="botId" value={bot.id} />
          <Field label="ID da pasta autorizada no Google Drive" hint={driveConfigured() ? "Nada é publicado na importação: você revisa a lista antes." : "Drive ainda não conectado no servidor (conta de serviço)."}>
            <input name="folderId" required className={inputClass} placeholder="1AbC…" disabled={!driveConfigured()} />
          </Field>
          <Button full disabled={!driveConfigured()}>
            <FolderDown size={18} /> Listar arquivos da pasta
          </Button>
        </form>
        <details className="mt-4 rounded-xl bg-surface-2 p-3 ring-1 ring-inset ring-line">
          <summary className="flex cursor-pointer items-center gap-2 text-sm font-medium text-muted">
            <FlaskConical size={16} /> Importar lista de teste (simulação)
          </summary>
          <form action={importManifestAction} className="mt-3 space-y-3">
            <input type="hidden" name="botId" value={bot.id} />
            <textarea name="manifest" rows={7} defaultValue={SAMPLE} className={`${inputClass} h-auto py-3 font-mono text-xs`} />
            <Button variant="secondary" full>
              Ver prévia da lista
            </Button>
          </form>
        </details>
      </Card>

      <Card>
        <SectionTitle>Lotes</SectionTitle>
        {batches.length === 0 ? (
          <Empty>Nenhum lote importado.</Empty>
        ) : (
          batches.map((b) => (
            <Link key={b.id} href={`/videos/lote/${b.id}`} className="block border-t border-line/70 first:border-t-0">
              <div className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium">{b.label}</div>
                  <div className="text-xs text-faint">
                    {b._count.videos} arquivo(s) · {formatLocal(b.createdAt)}
                  </div>
                </div>
                <Badge tone={b.status === "PREVIEW" ? "warn" : b.status === "APPROVED" ? "ok" : "neutral"}>
                  {{ PREVIEW: "Em revisão", APPROVED: "Aprovado", REJECTED: "Descartado", PAUSED: "Pausado" }[b.status]}
                </Badge>
              </div>
            </Link>
          ))
        )}
      </Card>

      <Card>
        <SectionTitle>Histórico</SectionTitle>
        {history.length === 0 ? (
          <Empty>Nenhum envio ainda.</Empty>
        ) : (
          history.map((p) => (
            <Row key={p.id}>
              <div className="min-w-0">
                <div className="truncate text-sm">{p.video.name}</div>
                <div className="text-xs text-faint">
                  {kindLabel[p.destination.kind]} · {formatLocal(p.finishedAt)}
                </div>
              </div>
              <Badge tone={POST_STATUS[p.status].tone}>{POST_STATUS[p.status].label}</Badge>
            </Row>
          ))
        )}
      </Card>

      <Card>
        <SectionTitle>Vídeos no privado do bot</SectionTitle>
        <p className="mb-3 text-xs text-muted">
          Cada pessoa pede com /video no privado do bot. As {s.freeCount} primeiras são grátis; depois precisa do Passe VIP. Os vídeos saem protegidos (sem encaminhar ou salvar).
          {" "}Com o Modo seguro ligado, nada sai: as entregas ficam como simuladas.
        </p>
        <div className="mb-4 grid grid-cols-3 gap-2">
          <Stat label="Pessoas" value={lib.viewers} />
          <Stat label="Grátis" value={lib.freeViews} />
          <Stat label="Com passe" value={lib.paidViews} />
        </div>
        {lib.library.length ? (
          lib.library.map((v, i) => (
            <Row key={v.id}>
              <div className="min-w-0">
                <div className="truncate text-sm font-medium">
                  {i + 1}. {v.caption?.slice(0, 40) || "Vídeo sem legenda"}
                </div>
                <div className="text-xs text-muted">
                  {v.durationSec ?? "?"}s · {v._count.views} entrega(s) {v.active ? "" : "· pausado"}
                </div>
              </div>
              <div className="flex shrink-0 gap-1">
                {(["up", "down"] as const).map((d) => (
                  <form key={d} action={libraryMoveAction}>
                    <input type="hidden" name="videoId" value={v.id} />
                    <input type="hidden" name="dir" value={d} />
                    <Button variant="ghost" size="sm" aria-label={d === "up" ? "Subir" : "Descer"}>
                      {d === "up" ? <ArrowUp size={16} /> : <ArrowDown size={16} />}
                    </Button>
                  </form>
                ))}
                <form action={libraryActiveAction}>
                  <input type="hidden" name="videoId" value={v.id} />
                  <input type="hidden" name="active" value={v.active ? "0" : "1"} />
                  <Button variant="ghost" size="sm" aria-label={v.active ? "Pausar" : "Reativar"}>
                    {v.active ? <Pause size={16} /> : <Play size={16} />}
                  </Button>
                </form>
              </div>
            </Row>
          ))
        ) : (
          <Empty>Biblioteca vazia. Mande vídeos ao bot no privado e adicione abaixo.</Empty>
        )}
        <div className="mt-4 border-t border-line/70 pt-3">
          <form action={fetchTestClipsAction} className="mb-3">
            <input type="hidden" name="botId" value={bot.id} />
            <Button variant="secondary" full>
              Buscar vídeos que eu mandei ao bot
            </Button>
          </form>
          {newClips.length ? (
            <form action={addLibraryAction} className="space-y-3">
              <select name="clipId" className={inputClass}>
                {newClips.map((c) => (
                  <option key={c.id} value={c.id}>
                    {formatLocal(c.receivedAt, s.timezone)} · {c.durationSec ?? "?"}s{c.caption ? ` · ${c.caption.slice(0, 30)}` : ""}
                  </option>
                ))}
              </select>
              <Button full>Adicionar à biblioteca</Button>
            </form>
          ) : (
            <p className="text-xs text-muted">Nenhum vídeo novo recebido.</p>
          )}
        </div>
      </Card>
      <Card>
        <SectionTitle>Envio único de validação</SectionTitle>
        <div className="mb-3 space-y-1 text-sm text-muted">
          <p>Manda <b className="text-ink">um único vídeo</b> para o grupo de TESTE privado e autorizado. Não liga fila, cobrança, convites nem postagem automática.</p>
          <p>
            Trava do servidor:{" "}
            {singleTestSendEnabled() ? <Badge tone="warn">liberada para 1 envio</Badge> : <Badge tone="ok">desligada (simula)</Badge>}
            {!ownerTelegramId() && <span className="ml-1">· falta OWNER_TELEGRAM_ID</span>}
          </p>
        </div>
        {!single.dest ? (
          <Empty>Cadastre, autorize e verifique um grupo de TESTE privado em Bots.</Empty>
        ) : single.used ? (
          <Empty>Envio único já usado neste grupo ({single.used.status}). Para outro teste, cadastre outro grupo de teste.</Empty>
        ) : (
          <>
            <form action={fetchTestClipsAction} className="mb-3">
              <input type="hidden" name="botId" value={bot.id} />
              <p className="mb-2 text-xs text-muted">1) No Telegram, mande o vídeo (MP4) para o bot no privado. 2) Toque abaixo: o painel só lê, não envia nada.</p>
              <Button variant="secondary" full>
                Buscar vídeos que eu mandei ao bot
              </Button>
            </form>
            {single.clips.length ? (
              <form action={sendTestClipAction} className="space-y-3">
                <select name="clipId" className={inputClass}>
                  {single.clips.map((c) => (
                    <option key={c.id} value={c.id}>
                      {formatLocal(c.receivedAt, s.timezone)} · {c.durationSec ?? "?"}s{c.caption ? ` · ${c.caption.slice(0, 30)}` : ""}
                    </option>
                  ))}
                </select>
                <label className="flex items-start gap-2 text-sm text-muted">
                  <input type="checkbox" name="confirm" className="mt-1 h-4 w-4 accent-[#3b82f6]" /> Confirmo: enviar 1 vídeo para o grupo de teste &quot;{single.dest.title ?? single.dest.chatId}&quot;. Não poderá ser repetido.
                </label>
                <Button variant="secondary" full>
                  Enviar o vídeo único
                </Button>
              </form>
            ) : (
              <Empty>Nenhum vídeo seu recebido pelo bot ainda.</Empty>
            )}
          </>
        )}
        {single.history.length > 0 && (
          <div className="mt-3 text-xs text-muted">
            {single.history.map((h) => (
              <div key={h.id}>
                {formatLocal(h.createdAt, s.timezone)} · {h.simulated ? "simulado" : h.status}
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
