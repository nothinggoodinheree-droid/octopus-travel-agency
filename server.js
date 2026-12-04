'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

// Muat .env sederhana (tanpa dependency). Env sistem tetap prioritas.
const envPath = path.join(__dirname, '.env');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
}

const { handleApiRequest, checkBasicAuth, unauthorized } = require('./lib/api');
const store = require('./store');

const PORT = Number(process.env.PORT || 3000);
const PUBLIC_DIR = path.join(__dirname, 'public');

/* --------------------------- static files --------------------------- */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
};

function serveStatic(res, pathname) {
  const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const filePath = path.resolve(PUBLIC_DIR, relative);
  if (!filePath.startsWith(PUBLIC_DIR + path.sep) && filePath !== path.join(PUBLIC_DIR, 'index.html')) {
    res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify({ ok: false, error: 'Akses ditolak' }));
  }
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ ok: false, error: 'File tidak ditemukan' }));
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(data);
  });
}

/* ------------------------------ server ------------------------------ */

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    if (url.pathname.startsWith('/api/')) {
      return await handleApiRequest(req, res);
    }
    // Aset PWA publik agar browser bisa memasang aplikasi sebelum login.
    const publicAsset = url.pathname === '/manifest.webmanifest'
      || url.pathname === '/sw.js'
      || url.pathname.startsWith('/icons/');
    if (!publicAsset && !checkBasicAuth(req)) return unauthorized(res);
    return serveStatic(res, url.pathname);
  } catch (err) {
    console.error('[error]', err);
    if (!res.headersSent) {
      const body = JSON.stringify({ ok: false, error: err.message || 'Kesalahan server' });
      res.writeHead(err.status || 500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(body);
      return;
    }
    res.end();
  }
});

server.listen(PORT, () => {
  console.log(`🐙 Octopus Travel Agency berjalan di http://localhost:${PORT}`);
  console.log(`   Database: ${store.mode === 'supabase' ? 'Supabase (' + process.env.SUPABASE_URL + ')' : store.mode === 'unconfigured' ? 'Belum dikonfigurasi' : 'SQLite lokal (data/octopus-travel.db)'}`);
  console.log(`   Akses: ${process.env.APP_PASSWORD ? 'dilindungi kata sandi (Basic Auth)' : 'tanpa kata sandi'}`);
});
