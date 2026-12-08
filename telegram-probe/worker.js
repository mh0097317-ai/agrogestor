// Teste de rede: o Cloudflare Worker consegue falar com a API do Telegram?
// Faz UMA consulta getMe com uma credencial PROPOSITALMENTE INVÁLIDA (fictícia, não é segredo).
// Passa se o Telegram responder em JSON recusando a credencial (ok:false, 401/404).
// Não envia nada, não guarda nada, não mostra URL nem credencial.
const FAKE = "000000000:CREDENCIAL_FICTICIA_SO_PARA_TESTE_DE_REDE";

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (request.method !== "GET" || url.pathname !== "/probe") {
      return new Response("Não encontrado", { status: 404 });
    }
    const out = { teste: "getMe com credencial inválida", passou: false };
    const t0 = Date.now();
    try {
      const r = await fetch(`https://api.telegram.org/bot${FAKE}/getMe`, {
        signal: AbortSignal.timeout(10_000),
      });
      out.http_status = r.status;
      out.content_type = r.headers.get("content-type");
      const text = await r.text();
      let body = null;
      try { body = JSON.parse(text); } catch { /* não é JSON */ }
      if (body && typeof body === "object") {
        out.telegram = { ok: body.ok, error_code: body.error_code, description: body.description };
        out.passou = body.ok === false && [401, 404].includes(body.error_code);
      } else {
        out.resposta = "não-JSON (" + text.slice(0, 60).replace(/[^\x20-\x7e]/g, "?") + ")";
      }
    } catch (e) {
      out.erro_rede = (e && e.name) + ": " + String(e && e.message).replace(/bot[^/\s]+/g, "bot***");
    }
    out.ms = Date.now() - t0;
    return Response.json(out, { headers: { "cache-control": "no-store" } });
  },
};
