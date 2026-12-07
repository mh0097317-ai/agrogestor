import { notFound } from "next/navigation";
import { requireOwner } from "@/lib/session";
import { prisma } from "@/lib/db";
import { flash } from "@/lib/flash";
import { Badge, Button, Card, Flash, PageHeader, SectionTitle, Stat } from "@/components/ui";
import { approveBatchAction, pauseBatchAction, rejectBatchAction } from "@/app/actions/painel";
import type { Issue } from "@/lib/videos/validate";

const ST = {
  PENDING_REVIEW: { l: "Válido", t: "ok" },
  INVALID: { l: "Inválido", t: "bad" },
  DUPLICATE: { l: "Duplicado", t: "warn" },
  APPROVED: { l: "Aprovado", t: "info" },
  REJECTED: { l: "Fora", t: "neutral" },
  PAUSED: { l: "Pausado", t: "warn" },
  PUBLISHED: { l: "Publicado", t: "ok" },
} as const;

function mb(n: bigint | null) {
  return n == null ? "?" : `${(Number(n) / 1024 / 1024).toFixed(1)} MB`;
}

export default async function BatchPage(props: PageProps<"/videos/lote/[id]">) {
  await requireOwner();
  const { id } = await props.params;
  const { ok, erro } = await flash(props.searchParams);
  const batch = await prisma.importBatch.findUnique({ where: { id }, include: { videos: { orderBy: { name: "asc" } } } });
  if (!batch) notFound();
  const valid = batch.videos.filter((v) => v.status === "PENDING_REVIEW");
  const count = (s: string) => batch.videos.filter((v) => v.status === s).length;
  return (
    <div className="space-y-4">
      <PageHeader title={batch.label} subtitle={batch.source === "drive" ? `Pasta do Drive ${batch.sourceRef}` : "Lista de teste"} back="/videos" />
      <Flash ok={ok} erro={erro} />
      <div className="grid grid-cols-3 gap-2">
        <Stat label="Válidos" value={valid.length} />
        <Stat label="Inválidos" value={count("INVALID")} />
        <Stat label="Duplicados" value={count("DUPLICATE")} />
      </div>
      <form action={approveBatchAction} className="space-y-4">
        <input type="hidden" name="batchId" value={batch.id} />
        <Card>
          <SectionTitle>Arquivos</SectionTitle>
          <ul>
            {batch.videos.map((v) => {
              const issues = (v.issues as Issue[] | null) ?? [];
              const st = ST[v.status as keyof typeof ST];
              return (
                <li key={v.id} className="border-t border-line/70 py-3 first:border-t-0 first:pt-0">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium">{v.name}</div>
                      <div className="text-xs text-faint">
                        {v.mimeType} · {mb(v.sizeBytes)}
                        {v.tier === "FREE" && v.freeSlot ? ` · grátis #${v.freeSlot}` : ""}
                      </div>
                    </div>
                    <Badge tone={st.t}>{st.l}</Badge>
                  </div>
                  {issues.length > 0 && (
                    <ul className="mt-1.5 space-y-0.5">
                      {issues.map((i) => (
                        <li key={i.code} className={`text-xs ${i.warn ? "text-warn" : "text-bad"}`}>
                          • {i.message}
                        </li>
                      ))}
                    </ul>
                  )}
                  {batch.status === "PREVIEW" && v.status === "PENDING_REVIEW" && (
                    <label className="mt-2 flex items-center gap-2 text-xs text-muted">
                      <input type="checkbox" name="exclude" value={v.id} className="h-4 w-4 accent-[#ef4444]" /> Deixar fora deste lote
                    </label>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
        {batch.status === "PREVIEW" && (
          <Card>
            <label className="flex items-start gap-3 text-sm">
              <input type="checkbox" name="attest" className="mt-0.5 h-5 w-5 shrink-0 accent-[#3b82f6]" />
              <span>Declaro que os vídeos válidos deste lote estão autorizados para uso comercial e para publicação no Telegram.</span>
            </label>
            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              <Button disabled={!valid.length}>Aprovar e agendar {valid.length} vídeo(s)</Button>
              <Button variant="danger" formAction={rejectBatchAction}>
                Descartar lote
              </Button>
            </div>
          </Card>
        )}
      </form>
      {(batch.status === "APPROVED" || batch.status === "PAUSED") && (
        <form action={pauseBatchAction}>
          <input type="hidden" name="batchId" value={batch.id} />
          <input type="hidden" name="paused" value={batch.status === "PAUSED" ? "0" : "1"} />
          <Button variant="secondary" full>
            {batch.status === "PAUSED" ? "Retomar lote" : "Pausar lote"}
          </Button>
        </form>
      )}
    </div>
  );
}
