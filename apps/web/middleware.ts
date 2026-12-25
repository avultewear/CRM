import { NextResponse, type NextRequest } from 'next/server';

/** Cabeçalhos de segurança das telas. Só roda script com o código sorteado a cada página (nonce): um script injetado não executa. */
export function middleware(pedido: NextRequest) {
  const nonce = btoa(crypto.randomUUID());
  const desenvolvimento = process.env.NODE_ENV !== 'production';
  const politica = [
    "default-src 'self'",
    // O modo de desenvolvimento do React precisa de eval; em produção ele fica proibido.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${desenvolvimento ? " 'unsafe-eval'" : ''}`,
    // Os gráficos e as telas usam estilo no próprio elemento.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self'${desenvolvimento ? ' ws:' : ''}`,
    "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'",
  ].join('; ');

  const cabecalhos = new Headers(pedido.headers);
  cabecalhos.set('x-nonce', nonce);
  cabecalhos.set('Content-Security-Policy', politica);
  const resposta = NextResponse.next({ request: { headers: cabecalhos } });
  resposta.headers.set('Content-Security-Policy', politica);
  resposta.headers.set('X-Frame-Options', 'DENY');
  resposta.headers.set('X-Content-Type-Options', 'nosniff');
  resposta.headers.set('Referrer-Policy', 'same-origin');
  resposta.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  if (!desenvolvimento && !process.env.SEM_HTTPS) resposta.headers.set('Strict-Transport-Security', 'max-age=31536000');
  return resposta;
}

export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'] };
