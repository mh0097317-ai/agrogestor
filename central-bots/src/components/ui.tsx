import Link from "next/link";
import { clsx } from "clsx";
import type { ReactNode } from "react";

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={clsx("rounded-2xl border border-line bg-surface/90 p-4 shadow-[0_1px_0_rgba(255,255,255,0.03)_inset] backdrop-blur", className)}>{children}</section>;
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <h2 className="text-[15px] font-semibold tracking-tight text-ink">{children}</h2>
      {action}
    </div>
  );
}

export function PageHeader({ title, subtitle, back }: { title: string; subtitle?: string; back?: string }) {
  return (
    <header className="mb-5">
      {back && (
        <Link href={back} className="mb-2 inline-flex items-center gap-1 text-sm text-brand">
          ‹ Voltar
        </Link>
      )}
      <h1 className="text-[26px] font-bold leading-tight tracking-tight">{title}</h1>
      {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
    </header>
  );
}

const tones = {
  ok: "bg-ok/12 text-ok ring-ok/25",
  warn: "bg-warn/12 text-warn ring-warn/25",
  bad: "bg-bad/12 text-bad ring-bad/25",
  info: "bg-brand/12 text-brand ring-brand/25",
  neutral: "bg-white/5 text-muted ring-white/10",
} as const;
export type Tone = keyof typeof tones;

export function Badge({ tone = "neutral", children, dot }: { tone?: Tone; children: ReactNode; dot?: boolean }) {
  return (
    <span className={clsx("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset", tones[tone])}>
      {dot && <span className="h-1.5 w-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}

export const BOT_STATUS: Record<string, { label: string; tone: Tone }> = {
  NOT_CONNECTED: { label: "Não conectado", tone: "neutral" },
  CONNECTED: { label: "Conectado", tone: "ok" },
  PAUSED: { label: "Pausado", tone: "warn" },
  ERROR: { label: "Com erro", tone: "bad" },
  DISABLED: { label: "Desligado", tone: "neutral" },
};

export function BotStatusBadge({ status }: { status: string }) {
  const s = BOT_STATUS[status] ?? BOT_STATUS.NOT_CONNECTED;
  return (
    <Badge tone={s.tone} dot>
      {s.label}
    </Badge>
  );
}

export const POST_STATUS: Record<string, { label: string; tone: Tone }> = {
  QUEUED: { label: "Na fila", tone: "info" },
  SENDING: { label: "Enviando", tone: "info" },
  SENT: { label: "Enviado", tone: "ok" },
  SIMULATED: { label: "Simulado", tone: "neutral" },
  UNCERTAIN: { label: "Incerto", tone: "warn" },
  FAILED: { label: "Falhou", tone: "bad" },
  CANCELLED: { label: "Cancelado", tone: "neutral" },
};

const btn = {
  primary: "bg-brand text-white hover:bg-brand-strong active:bg-brand-strong shadow-[0_8px_24px_-8px_rgba(59,130,246,0.6)]",
  secondary: "bg-surface-2 text-ink ring-1 ring-inset ring-line hover:bg-white/5",
  ghost: "text-brand hover:bg-brand/10",
  danger: "bg-bad/10 text-bad ring-1 ring-inset ring-bad/30 hover:bg-bad/15",
} as const;

export function buttonClass(variant: keyof typeof btn = "primary", size: "md" | "sm" = "md", full = false) {
  return clsx(
    "inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition disabled:cursor-not-allowed disabled:opacity-50",
    size === "md" ? "h-12 px-5 text-[15px]" : "h-9 px-3 text-sm",
    full && "w-full",
    btn[variant],
  );
}

export function Button({
  children,
  variant = "primary",
  size = "md",
  full,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof btn; size?: "md" | "sm"; full?: boolean }) {
  return (
    <button {...rest} className={clsx(buttonClass(variant, size, full), rest.className)}>
      {children}
    </button>
  );
}

export const inputClass =
  "block w-full rounded-xl border border-line bg-surface-2 px-3.5 h-12 text-ink placeholder:text-faint outline-none transition focus:border-brand focus:ring-4 focus:ring-brand/20";

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[13px] font-medium text-muted">{label}</span>
      {children}
      {hint && <span className="mt-1.5 block text-xs text-faint">{hint}</span>}
    </label>
  );
}

export function Flash({ ok, erro }: { ok?: string; erro?: string }) {
  if (!ok && !erro) return null;
  return (
    <div
      role="status"
      className={clsx("mb-4 rounded-xl px-4 py-3 text-sm ring-1 ring-inset", erro ? "bg-bad/10 text-bad ring-bad/25" : "bg-ok/10 text-ok ring-ok/25")}
    >
      {erro ?? ok}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-xl border border-dashed border-line px-4 py-5 text-center text-sm text-faint">{children}</p>;
}

export function Row({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={clsx("flex items-center justify-between gap-3 border-t border-line/70 py-3 first:border-t-0 first:pt-0 last:pb-0", className)}>{children}</div>;
}

export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="rounded-xl bg-surface-2 px-3 py-2.5 ring-1 ring-inset ring-line">
      <div className="text-[11px] font-medium uppercase tracking-wide text-faint">{label}</div>
      <div className="mt-0.5 text-lg font-semibold tabular-nums">{value}</div>
      {sub && <div className="text-xs text-muted">{sub}</div>}
    </div>
  );
}

export function Logo({ size = 44 }: { size?: number }) {
  return (
    <div
      className="grid place-items-center rounded-2xl bg-gradient-to-br from-[#4f8dff] to-[#1d4ed8] shadow-[0_10px_30px_-10px_rgba(59,130,246,0.8)]"
      style={{ width: size, height: size }}
    >
      <svg width={size * 0.55} height={size * 0.55} viewBox="0 0 24 24" fill="none" aria-hidden>
        <path d="M21.5 4.5 2.9 11.7c-.9.4-.9 1.6 0 1.9l4.6 1.5 1.8 5.5c.3.8 1.3 1 1.9.4l2.6-2.5 4.7 3.4c.7.5 1.6.1 1.8-.7L22.9 5.9c.2-1-.6-1.8-1.4-1.4Z" fill="white" fillOpacity=".95" />
        <path d="m7.5 15.1 10-7.4-7.6 8.6" stroke="#1d4ed8" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    </div>
  );
}
