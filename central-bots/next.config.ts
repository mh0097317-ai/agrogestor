import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
];

// Atrás de um proxy (ex.: porta encaminhada do GitHub Codespaces) o Origin difere do Host.
// Libera SÓ o host exato informado; sem a variável, nada muda.
const extraOrigin = process.env.SERVER_ACTIONS_ALLOWED_ORIGIN?.trim();

const nextConfig: NextConfig = {
  poweredByHeader: false,
  ...(extraOrigin ? { experimental: { serverActions: { allowedOrigins: [extraOrigin] } } } : {}),
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
