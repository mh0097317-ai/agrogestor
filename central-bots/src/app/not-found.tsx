import Link from "next/link";

export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center px-6 text-center">
      <div>
        <p className="text-sm text-muted">Página não encontrada.</p>
        <Link href="/" className="mt-3 inline-block text-sm font-medium text-brand">
          Ir para o início
        </Link>
      </div>
    </main>
  );
}
