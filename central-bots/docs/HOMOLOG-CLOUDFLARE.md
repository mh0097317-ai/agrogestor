# Homologação no Cloudflare Workers (OpenNext) — resultado

Branch: `claude/central-bots-cloudflare-homolog` (a partir de `d663b09`). Nada foi publicado.

## O que mudou para rodar no Worker
- `@opennextjs/cloudflare` + `wrangler` (só desenvolvimento); `open-next.config.ts` sem cache em R2.
- `wrangler.jsonc`: worker `central-bots-homolog`, sem cron, sem R2/KV, travas em `false` (envios,
  envio único, Consultas). Segredos ficam fora do arquivo.
- Prisma sem motor nativo (`engineType = "client"`) com `@prisma/adapter-pg` (TCP direto ao Postgres/Neon).
  No Worker cada requisição tem o seu cliente (conexões não podem ser reaproveitadas entre requisições).
- Correção encontrada no caminho: o pagamento VIP lia o bot fora da transação usando outra conexão;
  agora lê antes (com poucas conexões isso travava pagamentos simultâneos).

## Testes (runtime local do Worker — workerd via `wrangler dev`, banco Postgres separado)
| Verificação | Resultado |
|---|---|
| Build OpenNext (Next 16.5) | passou (aviso: proxy em Node é "experimental" no OpenNext) |
| Prisma no Worker (consultas, transações, travas) | passou |
| Primeiro acesso cria o dono e depois some (404) | passou |
| Login / senha errada recusada | passou |
| Faixa "Modo seguro ligado" | passou |
| Logout; depois dele painel e API bloqueados | passou |
| Aba privada (sem cookie) e cookie inventado → login / 401 | passou |
| Rotas sem login: páginas → /login; `/api/painel/status`, `/api/cron/tick`, webhook → 401 | passou |
| Testes automáticos (Node, 48) | passaram |

## Cabe no Workers Free? **Não, de forma confiável.**
Limite do Free: **10 ms de CPU por requisição** (acima disso: erro 1102). Medido no workerd local
(número aproximado, inclui alguns ms de sobra do modo de desenvolvimento):
- páginas do painel logado: ~25 a 65 ms de CPU por página;
- tela de login (sem banco): ~20 ms;
- login (bcrypt custo 12): ~400 a 550 ms.

O plano Free não pede cartão, mas o painel estouraria o limite na maioria das telas e o login falharia
sempre. Workers Paid resolveria, mas é pago — fora do escopo aprovado.
