import { connection } from "next/server";
import { notFound } from "next/navigation";
import { NewPasswordForm } from "@/components/auth-forms";
import { firstAccessAction } from "@/app/actions/auth";
import { prisma } from "@/lib/db";

// Só existe enquanto não houver conta e houver SETUP_CODE no servidor.
export default async function FirstAccessPage() {
  await connection(); // lê configuração do servidor a cada pedido
  if ((process.env.SETUP_CODE ?? "").length < 16 || (await prisma.adminUser.count()) > 0) notFound();
  return (
    <>
      <h2 className="text-lg font-semibold">Primeiro acesso</h2>
      <p className="mb-5 mt-1 text-sm text-muted">Crie a senha do proprietário. Esta página se desativa depois.</p>
      <NewPasswordForm action={firstAccessAction} withCode />
    </>
  );
}
