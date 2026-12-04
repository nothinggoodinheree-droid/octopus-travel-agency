import { next } from '@vercel/functions';

// Aset publik agar browser bisa memasang PWA sebelum login.
const PUBLIC_PATHS = ['/api/meta', '/manifest.webmanifest', '/sw.js'];
const PUBLIC_PREFIXES = ['/icons/'];

function isPublic(pathname: string) {
  return PUBLIC_PATHS.includes(pathname) || PUBLIC_PREFIXES.some((p) => pathname.startsWith(p));
}

function isAuthorized(request: Request) {
  const password = process.env.APP_PASSWORD;
  if (!password) return true; // proteksi nonaktif kalau belum diset
  const header = request.headers.get('authorization') || '';
  if (!header.startsWith('Basic ')) return false;
  try {
    const decoded = Buffer.from(header.slice(6), 'base64').toString('utf8');
    const provided = decoded.includes(':') ? decoded.slice(decoded.indexOf(':') + 1) : decoded;
    return provided === password;
  } catch {
    return false;
  }
}

export default function proxy(request: Request) {
  const { pathname } = new URL(request.url);
  if (isPublic(pathname) || isAuthorized(request)) return next();

  return new Response(JSON.stringify({ ok: false, error: 'Autentikasi diperlukan' }), {
    status: 401,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'WWW-Authenticate': 'Basic realm="Octopus Travel Agency", charset="UTF-8"',
      'Cache-Control': 'no-store',
    },
  });
}
