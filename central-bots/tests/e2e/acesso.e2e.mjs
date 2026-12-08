// Teste de aceite no navegador (iPhone 14 emulado).
// Uso: BASE_URL=http://localhost:3100 OWNER_EMAIL=... E2E_PASSWORD=... node tests/e2e/acesso.e2e.mjs
// Obs.: o teste faz 1 login com senha errada de propósito. Rodar mais de 4 vezes em 15 min aciona a trava
// contra força bruta (5 erros por e-mail): espere 15 min ou limpe a tabela "LoginAttempt" do banco LOCAL.
import { createRequire } from "node:module";
const { chromium, devices } = createRequire(import.meta.url)("playwright"); // usa o Playwright já instalado no ambiente
import assert from "node:assert/strict";

const BASE = process.env.BASE_URL ?? "http://localhost:3100";
const OUT = process.env.SHOTS_DIR ?? "docs/telas";
const results = [];
const step = async (name, fn) => {
  await fn();
  results.push(`✔ ${name}`);
};

const browser = await chromium.launch();
// Captura de página inteira: o menu fixo do rodapé vai para o fim da imagem (no aparelho ele fica preso embaixo).
async function fullShot(p, path) {
  const tag = await p.addStyleTag({ content: "nav.fixed{position:static!important}" });
  await p.screenshot({ path, fullPage: true });
  await tag.evaluate((el) => el.remove());
}
const iphone = await browser.newContext({ ...devices["iPhone 14"], locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
const page = await iphone.newPage();

await step("acesso direto ao painel sem login redireciona para /login", async () => {
  for (const path of ["/", "/videos", "/vip", "/bots", "/afiliados", "/consultas"]) {
    await page.goto(BASE + path);
    assert.equal(new URL(page.url()).pathname, "/login", path);
  }
});

await step("API do painel sem sessão responde 401", async () => {
  const r = await page.request.get(BASE + "/api/painel/status");
  assert.equal(r.status(), 401);
});

await step("cookie inventado não abre o painel (validação no servidor)", async () => {
  const ctx = await browser.newContext();
  await ctx.addCookies([{ name: "cb_session", value: "inventado-0123456789-abcdefghijklmnopqrstuv", url: BASE }]);
  const p = await ctx.newPage();
  await p.goto(BASE + "/videos");
  assert.equal(new URL(p.url()).pathname, "/login");
  const r = await p.request.get(BASE + "/api/painel/status");
  assert.equal(r.status(), 401);
  await ctx.close();
});

await step("agendador e webhook recusam chamadas sem segredo", async () => {
  assert.equal((await page.request.get(BASE + "/api/cron/tick")).status(), 401);
  assert.equal((await page.request.post(BASE + "/api/telegram/x", { data: { update_id: 1 } })).status(), 401);
});

await step("tela de login (iPhone)", async () => {
  await page.goto(BASE + "/login");
  await page.screenshot({ path: `${OUT}/01-login-iphone.png` });
});

await step("mostrar senha alterna o campo", async () => {
  const pw = page.locator('input[name="password"]');
  await pw.fill("abc");
  assert.equal(await pw.getAttribute("type"), "password");
  await page.getByRole("button", { name: "Mostrar senha" }).click();
  assert.equal(await pw.getAttribute("type"), "text");
  await page.getByRole("button", { name: "Ocultar senha" }).click();
  assert.equal(await pw.getAttribute("type"), "password");
});

await step("senha errada mostra erro e não entra", async () => {
  await page.fill('input[name="email"]', process.env.OWNER_EMAIL);
  await page.fill('input[name="password"]', "senha-errada-123");
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.getByText("E-mail ou senha incorretos.").waitFor();
  assert.equal(new URL(page.url()).pathname, "/login");
  await page.screenshot({ path: `${OUT}/02-login-erro-iphone.png` });
});

await step("recuperação de acesso disponível e com resposta neutra", async () => {
  await page.goto(BASE + "/recuperar");
  await page.fill('input[name="email"]', "alguem@exemplo.com");
  await page.getByRole("button", { name: /Enviar link/ }).click();
  await page.getByText(/Se o e-mail for o do proprietário/).waitFor();
  await page.screenshot({ path: `${OUT}/03-recuperar-iphone.png` });
});

await step("login correto abre o painel autenticado", async () => {
  await page.goto(BASE + "/login");
  await page.fill('input[name="email"]', process.env.OWNER_EMAIL);
  await page.fill('input[name="password"]', process.env.E2E_PASSWORD);
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.waitForURL(BASE + "/");
  for (const t of ["Vídeos VIP", "Afiliados", "Consultas"]) await page.getByRole("heading", { name: t, exact: true }).waitFor();
  for (const t of ["Próxima postagem", "Últimos resultados"]) await page.getByText(t).first().waitFor();
  await fullShot(page, `${OUT}/04-painel-iphone.png`);
  const r = await page.request.get(BASE + "/api/painel/status");
  assert.equal(r.status(), 200);
});

await step("módulo de vídeos: próxima postagem, fila e resultados", async () => {
  await page.goto(BASE + "/videos");
  await page.getByText("Fila VIP").waitFor();
  await fullShot(page, `${OUT}/05-videos-iphone.png`);
});

await step("revisão de lote com inválidos e duplicados", async () => {
  await page.goto(BASE + "/videos");
  await page.getByText("Lote 2 — novos").click();
  await page.getByText("Duplicado").first().waitFor();
  await fullShot(page, `${OUT}/06-lote-revisao-iphone.png`);
});

await step("passe VIP e bots", async () => {
  await page.goto(BASE + "/vip");
  await page.getByText("Preço do passe").waitFor();
  await fullShot(page, `${OUT}/07-vip-iphone.png`);
  await page.goto(BASE + "/bots");
  await page.getByText("Seus bots").waitFor();
  await page.getByText("Bot de vídeos (homologação)").click();
  await page.getByText("Destinos").first().waitFor();
  await fullShot(page, `${OUT}/08-bot-iphone.png`);
});

await step("sair encerra a sessão no servidor", async () => {
  const cookie = (await iphone.cookies()).find((c) => c.name === "cb_session");
  await page.goto(BASE + "/");
  await page.getByRole("button", { name: /Sair/ }).click();
  await page.waitForURL(BASE + "/login");
  const ctx = await browser.newContext();
  await ctx.addCookies([{ ...cookie }]);
  const r = await ctx.request.get(BASE + "/api/painel/status");
  assert.equal(r.status(), 401, "cookie antigo deveria estar revogado");
  await ctx.close();
});

const desktop = await browser.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 1, locale: "pt-BR" });
const dp = await desktop.newPage();
await step("painel no computador", async () => {
  await dp.goto(BASE + "/login");
  await dp.screenshot({ path: `${OUT}/09-login-desktop.png` });
  await dp.fill('input[name="email"]', process.env.OWNER_EMAIL);
  await dp.fill('input[name="password"]', process.env.E2E_PASSWORD);
  await dp.getByRole("button", { name: "Entrar" }).click();
  await dp.waitForURL(BASE + "/");
  await fullShot(dp, `${OUT}/10-painel-desktop.png`);
});

await browser.close();
console.log(results.join("\n"));
console.log(`\n${results.length} verificações passaram.`);
