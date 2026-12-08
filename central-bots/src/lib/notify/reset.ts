// Entrega do link de recuperação: e-mail (Resend) e/ou Telegram do proprietário.
// O link nunca é escrito em log.
import { appUrl } from "../config";
import { prisma } from "../db";
import { act } from "../telegram/gate";

export function resetChannels() {
  return {
    email: !!(process.env.RESEND_API_KEY && process.env.RESET_EMAIL_FROM),
    telegram: !!process.env.OWNER_TELEGRAM_ID,
  };
}

export async function deliverResetLink(email: string, token: string) {
  const link = `${appUrl()}/redefinir?token=${encodeURIComponent(token)}`;
  const ch = resetChannels();
  let delivered = false;
  if (ch.email) {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({
        from: process.env.RESET_EMAIL_FROM,
        to: email,
        subject: "Central de Bots — redefinir senha",
        text: `Para criar uma nova senha, abra o link abaixo (vale 30 minutos):\n\n${link}\n\nSe não foi você, ignore este e-mail.`,
      }),
    }).catch(() => null);
    delivered = !!res?.ok;
  }
  if (ch.telegram) {
    const bot = await prisma.bot.findFirst({ where: { tokenEncrypted: { not: null }, status: "CONNECTED" } });
    if (bot) {
      const r = await act(bot, "sendMessage", { chat_id: Number(process.env.OWNER_TELEGRAM_ID), text: `Central de Bots — redefinir senha (30 min):\n${link}` }).catch(() => null);
      delivered = delivered || (!!r && !r.simulated);
    }
  }
  return delivered;
}
