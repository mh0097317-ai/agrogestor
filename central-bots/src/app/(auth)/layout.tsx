import { Logo } from "@/components/ui";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="pt-safe mx-auto flex min-h-dvh w-full max-w-[420px] flex-col justify-center px-5 py-10">
      <div className="mb-8 flex flex-col items-center text-center">
        <Logo size={56} />
        <h1 className="mt-4 text-[28px] font-bold tracking-tight">Central de Bots</h1>
        <p className="mt-1 text-sm text-muted">Painel privado do proprietário</p>
      </div>
      <div className="rounded-3xl border border-line bg-surface/90 p-5 shadow-2xl shadow-black/40 backdrop-blur sm:p-6">{children}</div>
      <p className="mt-6 text-center text-xs text-faint">Acesso restrito. Não há cadastro público.</p>
    </main>
  );
}
