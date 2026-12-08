export async function flash(sp: Promise<Record<string, string | string[] | undefined>>) {
  const q = await sp;
  const one = (v: unknown) => (typeof v === "string" ? v : undefined);
  return { ok: one(q.ok), erro: one(q.erro), q };
}
