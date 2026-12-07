import { redirect } from "next/navigation";
import { LoginForm } from "@/components/auth-forms";
import { loginAction } from "@/app/actions/auth";
import { currentOwner } from "@/lib/session";

export default async function LoginPage(props: PageProps<"/login">) {
  if (await currentOwner()) redirect("/");
  const q = await props.searchParams;
  const notice = q.ok === "senha" ? "Senha alterada. Entre com a nova senha." : q.ok === "conta" ? "Conta criada. Entre para continuar." : undefined;
  return (
    <>
      <h2 className="mb-5 text-lg font-semibold">Entrar</h2>
      <LoginForm action={loginAction} notice={notice} />
    </>
  );
}
