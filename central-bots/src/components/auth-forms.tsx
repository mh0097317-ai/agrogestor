"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { Button, Field, inputClass } from "./ui";
import type { FormState } from "@/app/actions/auth";

function PasswordInput({ name, autoComplete, placeholder }: { name: string; autoComplete: string; placeholder?: string }) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input name={name} type={show ? "text" : "password"} autoComplete={autoComplete} required placeholder={placeholder} className={`${inputClass} pr-12`} />
      <button
        type="button"
        onClick={() => setShow((s) => !s)}
        aria-label={show ? "Ocultar senha" : "Mostrar senha"}
        aria-pressed={show}
        className="absolute inset-y-0 right-0 grid w-12 place-items-center text-muted hover:text-ink"
      >
        {show ? <EyeOff size={19} /> : <Eye size={19} />}
      </button>
    </div>
  );
}

function Message({ state }: { state: FormState }) {
  if (!state?.error && !state?.ok) return null;
  return (
    <p role="alert" className={`rounded-xl px-3.5 py-2.5 text-sm ring-1 ring-inset ${state.error ? "bg-bad/10 text-bad ring-bad/25" : "bg-ok/10 text-ok ring-ok/25"}`}>
      {state.error ?? state.ok}
    </p>
  );
}

export function LoginForm({ action, notice }: { action: (s: FormState, f: FormData) => Promise<FormState>; notice?: string }) {
  const [state, formAction, pending] = useActionState(action, notice ? { ok: notice } : undefined);
  return (
    <form action={formAction} className="space-y-4">
      <Field label="E-mail">
        <input name="email" type="email" inputMode="email" autoComplete="username" autoCapitalize="none" required placeholder="voce@exemplo.com" className={inputClass} />
      </Field>
      <Field label="Senha">
        <PasswordInput name="password" autoComplete="current-password" placeholder="Sua senha" />
      </Field>
      <Message state={state} />
      <Button type="submit" full disabled={pending}>
        {pending && <Loader2 size={18} className="animate-spin" />} Entrar
      </Button>
      <div className="text-center">
        <Link href="/recuperar" className="text-sm font-medium text-brand">
          Esqueci minha senha
        </Link>
      </div>
    </form>
  );
}

export function ResetRequestForm({ action }: { action: (s: FormState, f: FormData) => Promise<FormState> }) {
  const [state, formAction, pending] = useActionState(action, undefined);
  return (
    <form action={formAction} className="space-y-4">
      <Field label="E-mail do proprietário">
        <input name="email" type="email" inputMode="email" autoComplete="username" autoCapitalize="none" required className={inputClass} />
      </Field>
      <Message state={state} />
      <Button type="submit" full disabled={pending}>
        {pending && <Loader2 size={18} className="animate-spin" />} Enviar link de recuperação
      </Button>
    </form>
  );
}

export function NewPasswordForm({ action, token, withCode }: { action: (s: FormState, f: FormData) => Promise<FormState>; token?: string; withCode?: boolean }) {
  const [state, formAction, pending] = useActionState(action, undefined);
  return (
    <form action={formAction} className="space-y-4">
      {token && <input type="hidden" name="token" value={token} />}
      {withCode && (
        <>
          <Field label="Código de configuração" hint="Valor de SETUP_CODE definido no servidor.">
            <input name="code" type="password" autoComplete="off" required className={inputClass} />
          </Field>
          <Field label="E-mail do proprietário">
            <input name="email" type="email" inputMode="email" autoComplete="username" autoCapitalize="none" required className={inputClass} />
          </Field>
        </>
      )}
      <Field label="Nova senha" hint="Pelo menos 12 caracteres, com letras e números.">
        <PasswordInput name="password" autoComplete="new-password" />
      </Field>
      <Field label="Repita a senha">
        <PasswordInput name="confirm" autoComplete="new-password" />
      </Field>
      <Message state={state} />
      <Button type="submit" full disabled={pending}>
        {pending && <Loader2 size={18} className="animate-spin" />} Salvar senha
      </Button>
    </form>
  );
}
