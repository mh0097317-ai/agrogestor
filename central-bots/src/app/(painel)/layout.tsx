import { LogOut, ShieldCheck } from "lucide-react";
import { requireOwner } from "@/lib/session";
import { logoutAction } from "@/app/actions/auth";
import { BottomNav, SideNav } from "@/components/nav";
import { Logo } from "@/components/ui";
import { isLive } from "@/lib/telegram/gate";

export default async function PainelLayout({ children }: { children: React.ReactNode }) {
  const owner = await requireOwner();
  const live = isLive();
  return (
    <div className="min-h-dvh">
      <header className="pt-safe sticky top-0 z-20 border-b border-line/60 bg-bg/80 backdrop-blur-xl">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 md:px-6">
          <div className="flex items-center gap-2.5">
            <Logo size={30} />
            <span className="text-[15px] font-semibold tracking-tight">Central de Bots</span>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`hidden items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset sm:inline-flex ${live ? "bg-bad/10 text-bad ring-bad/30" : "bg-ok/10 text-ok ring-ok/25"}`}
              title={live ? "Ações reais habilitadas" : "Nenhum envio real: tudo é simulado"}
            >
              <ShieldCheck size={13} /> {live ? "Envios reais" : "Modo seguro"}
            </span>
            <form action={logoutAction}>
              <button className="grid h-9 w-9 place-items-center rounded-xl text-muted hover:bg-white/5 hover:text-ink" aria-label={`Sair (${owner.email})`} title="Sair">
                <LogOut size={18} />
              </button>
            </form>
          </div>
        </div>
      </header>
      <div className="mx-auto flex max-w-6xl gap-8 px-4 pb-28 pt-5 md:px-6 md:pb-12">
        <aside className="hidden w-52 shrink-0 md:block">
          <div className="sticky top-20">
            <SideNav />
          </div>
        </aside>
        <main className="min-w-0 flex-1">{children}</main>
      </div>
      <BottomNav />
    </div>
  );
}
