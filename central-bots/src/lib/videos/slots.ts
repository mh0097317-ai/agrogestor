// Horários de publicação no fuso configurado (padrão: 12:00 e 19:00 em America/Sao_Paulo).
import { TZDate } from "@date-fns/tz";

export function parseSlots(slots: string[]): { h: number; m: number }[] {
  return slots
    .map((s) => {
      const [h, m] = s.split(":").map(Number);
      return { h, m: m || 0 };
    })
    .filter((s) => s.h >= 0 && s.h < 24 && s.m >= 0 && s.m < 60)
    .sort((a, b) => a.h * 60 + a.m - (b.h * 60 + b.m));
}

// Gera instantes (UTC) de slots >= from, em ordem.
export function* slotsFrom(from: Date, tz: string, slots: string[]): Generator<Date> {
  const parsed = parseSlots(slots);
  if (!parsed.length) return;
  const local = new TZDate(from.getTime(), tz);
  let y = local.getFullYear();
  let mo = local.getMonth();
  let d = local.getDate();
  for (let i = 0; i < 3660; i++) {
    for (const s of parsed) {
      const at = new TZDate(y, mo, d, s.h, s.m, 0, 0, tz);
      if (at.getTime() >= from.getTime()) yield new Date(at.getTime());
    }
    const next = new TZDate(y, mo, d + 1, 12, 0, 0, 0, tz);
    y = next.getFullYear();
    mo = next.getMonth();
    d = next.getDate();
  }
}

// Atribui os primeiros horários livres aos itens, na ordem dada.
export function assignSlots<T extends string>(ids: T[], taken: Set<number>, from: Date, tz: string, slots: string[]): Map<T, Date> {
  const out = new Map<T, Date>();
  if (!ids.length) return out;
  const it = slotsFrom(from, tz, slots);
  for (const id of ids) {
    for (;;) {
      const n = it.next();
      if (n.done) return out;
      if (!taken.has(n.value.getTime())) {
        out.set(id, n.value);
        break;
      }
    }
  }
  return out;
}

export function formatLocal(d: Date | null | undefined, tz = "America/Sao_Paulo"): string {
  if (!d) return "—";
  return new Intl.DateTimeFormat("pt-BR", { timeZone: tz, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(d);
}
