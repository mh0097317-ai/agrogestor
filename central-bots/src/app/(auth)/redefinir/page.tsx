import { NewPasswordForm } from "@/components/auth-forms";
import { resetPasswordAction } from "@/app/actions/auth";

export default async function ResetPage(props: PageProps<"/redefinir">) {
  const { token } = await props.searchParams;
  return (
    <>
      <h2 className="mb-5 text-lg font-semibold">Criar nova senha</h2>
      {typeof token === "string" && token ? <NewPasswordForm action={resetPasswordAction} token={token} /> : <p className="text-sm text-bad">Link inválido.</p>}
    </>
  );
}
