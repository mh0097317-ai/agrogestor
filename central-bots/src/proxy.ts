import { NextResponse, type NextRequest } from "next/server";

// Checagem otimista (sem banco): sem cookie de sessão, nem chega à página.
// A autorização real acontece no servidor, em requireOwner()/ownerOrUnauthorized().
const PUBLIC = [/^\/login$/, /^\/recuperar$/, /^\/redefinir$/, /^\/primeiro-acesso$/, /^\/api\/telegram\//, /^\/api\/cron\//];

export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (PUBLIC.some((r) => r.test(pathname))) return NextResponse.next();
  if (req.cookies.has("cb_session")) return NextResponse.next();
  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "não autenticado" }, { status: 401 });
  }
  return NextResponse.redirect(new URL("/login", req.url));
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg|robots.txt).*)"],
};
