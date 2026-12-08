import { connection } from "next/server";
import Link from "next/link";
import { ResetRequestForm } from "@/components/auth-forms";
import { requestResetAction } from "@/app/actions/auth";
import { resetChannels } from "@/lib/notify/reset";

export default async function RecoverPage() {
  await connection(); // lê configuração do servidor a cada pedido
  const ch = resetChannels();
  const none = !ch.email && !ch.telegram;
  return (
    <>
      <h2 className="text-lg font-semibold">Recuperar acesso</h2>
      <p className="mb-5 mt-1 text-sm text-muted">Enviamos um link de uso único, válido por 30 minutos.</p>
      {none && (
        <p className="mb-4 rounded-xl bg-warn/10 px-3.5 py-2.5 text-sm text-warn ring-1 ring-inset ring-warn/25">
          Nenhum canal de recuperação configurado no servidor ainda (e-mail ou Telegram). Veja “Recuperação de acesso” no README.
        </p>
      )}
      <ResetRequestForm action={requestResetAction} />
      <div className="mt-4 text-center">
        <Link href="/login" className="text-sm font-medium text-brand">
          Voltar ao login
        </Link>
      </div>
    </>
  );
}
