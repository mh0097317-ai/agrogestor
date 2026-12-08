// Uso (no terminal do servidor/nuvem, nunca em chat):
//   npm run owner:create            → cria a conta do proprietário (e-mail = OWNER_EMAIL)
//   npm run owner:reset-password    → define nova senha e derruba sessões
// A senha é digitada sem eco e não é gravada em log.
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { createOwner, setPasswordDirect } from "../src/lib/auth-core";
import { prisma } from "../src/lib/db";

function ask(q: string, hidden = false): Promise<string> {
  let muted = false;
  const out = new Writable({ write: (c, e, cb) => (muted ? cb() : process.stdout.write(c, e, cb)) });
  const rl = createInterface({ input: process.stdin, output: out, terminal: true });
  return new Promise((res) => {
    rl.question(q, (a) => {
      rl.close();
      if (hidden) process.stdout.write("\n");
      res(a);
    });
    muted = hidden;
  });
}

async function main() {
  const mode = process.argv[2];
  const email = process.env.OWNER_EMAIL;
  if (!email) throw new Error("Defina OWNER_EMAIL.");
  const pw = await ask("Nova senha: ", true);
  if (pw !== (await ask("Repita: ", true))) throw new Error("As senhas não conferem.");
  if (mode === "create") await createOwner(email, pw);
  else if (mode === "reset") await setPasswordDirect(email, pw);
  else throw new Error("modo inválido");
  console.log("Pronto.");
}

main()
  .catch((e) => {
    console.error((e as Error).message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
